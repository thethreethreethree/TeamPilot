// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Adding a prospect whose answer is lost (2026-12-24): the deal may exist, so the form says so, keeps what was typed and
 * reads the list again, where a refusal with a sentence still says that sentence.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";
import { PROSPECTS_ROUTE_MAX_S } from "@/lib/coach/remote/prospectsRouteWindow";

// Review round 47: a lost add is judged against the prospects route's time, so each lost POST here comes back after
// that time plus the margin (a read inside it: RemotePipeline.addWindow.round47).
const realNow = Date.now.bind(Date);
let skew = 0;
const late = () => { skew += (PROSPECTS_ROUTE_MAX_S + 16) * 1000; };
beforeEach(() => { skew = 0; vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew); });
afterEach(() => { vi.restoreAllMocks(); });

const NO_ANSWER = /The server did not answer, so the prospect may have been added/;
const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));

type Answer = "throw" | "gateway" | "timeout" | "cutoff" | "sentence500" | "refused" | "bare4xx";
function stub(answer: Answer) {
  const seen = { posts: 0, listReads: 0 };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") {
        seen.posts += 1;
        if (answer === "throw") { late(); throw new TypeError("Failed to fetch"); }
        if (answer === "gateway") return new Response("<html>Bad gateway</html>", { status: 504 });
        if (answer === "timeout") return new Response("", { status: 408 });
        if (answer === "cutoff") return new Response('{"id":"ne', { status: 200 });
        if (answer === "sentence500") return new Response(JSON.stringify({ error: "Couldn't add the prospect right now." }), { status: 500 });
        if (answer === "bare4xx") return new Response("<html>Too many requests</html>", { status: 429 });
        return new Response(JSON.stringify({ error: "Name is required." }), { status: 400 });
      }
      if (url.startsWith("/api/coach/remote/prospects")) {
        seen.listReads += 1;
        return list();
      }
      return new Response(JSON.stringify({}));
    })
  );
  return seen;
}

async function addAcme() {
  render(<RemotePipeline />);
  fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
  fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
  fireEvent.change(screen.getByPlaceholderText(/Deal amount, e.g./), { target: { value: "1500" } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("adding a prospect when the answer is lost", () => {
  // "timeout": this screen's copy of the rule left out 408; it now uses the shared answerMayHaveLanded.
  it.each(["throw", "gateway", "timeout", "cutoff"] as const)("%s: says it may have been added, keeps the form, and reads the list again", async (answer) => {
    const seen = stub(answer);
    await addAcme();
    await waitFor(() => expect(seen.listReads).toBeGreaterThan(0));
    const before = seen.listReads;
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    // The list read again works and does not show it: said as information, with a deliberate way to add the same name.
    expect((await screen.findByText(/^The server did not answer, and the list read again does not show this prospect, so it was probably not added\. Press Add to pipeline again anyway to add it\.$/)).getAttribute("role")).toBe("status");
    await waitFor(() => expect(seen.listReads).toBe(before + 1));
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Acme");
    expect((screen.getByPlaceholderText(/Deal amount, e.g./) as HTMLInputElement).value).toBe("1500");
    expect(seen.posts).toBe(1);
  });

  it.each([
    ["sentence500", /Couldn't add the prospect right now\./],
    ["refused", /Name is required\./],
    ["bare4xx", /Couldn't add the prospect\./],
  ] as const)("%s: says the route's sentence, not that it may have been added", async (answer, sentence) => {
    const seen = stub(answer);
    await addAcme();
    await waitFor(() => expect(seen.listReads).toBeGreaterThan(0));
    const before = seen.listReads;
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(screen.queryByText(NO_ANSWER)).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.listReads).toBe(before);
  });
});

describe("adding a prospect when the answer is lost: what the read after it found", () => {
  const row = (id: string, name: string) => ({ id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
  const listOf = (rows: unknown[]) => new Response(JSON.stringify({ prospects: rows, totals: { open: { count: rows.length, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
  function serve(second: "works" | "fails") {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { late(); throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) {
        reads += 1;
        if (reads === 1) return listOf([row("p0", "Globex")]);
        if (second === "fails") throw new TypeError("Failed to fetch");
        return listOf([row("p0", "Globex"), row("p1", "Initech")]);
      }
      return new Response(JSON.stringify({}));
    }));
  }
  async function add() {
    render(<RemotePipeline />);
    await screen.findByText("Globex");
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
  }

  // Supervisor round 36: a new deal by this name in the list read again is the one just added: the form closes on it.
  it("a re-read that finds the prospect closes the form on it and says it was added", async () => {
    serve("works");
    await add();
    expect(await screen.findByText(/The server did not answer, but “Initech” was added\./)).toBeTruthy();
    expect(screen.getAllByText("Initech").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Prospect name")).toBeNull();
  });

  it("a re-read that fails says the list could not be read, and keeps the list on screen", async () => {
    serve("fails");
    await add();
    const line = await screen.findByText(/^The server did not answer, so the prospect may have been added, and the list could not be read again\. Press Try again to read it\. Add to pipeline waits until then, so it is not added twice\./);
    expect(line.closest("[role=alert]")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Add to pipeline/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Globex")).toBeTruthy();
    expect(screen.queryByText(/if it is not there/)).toBeNull();
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
  });
});

/**
 * (sweep 2026-12-25) The held line said to reload the page, which threw away the form as typed. Its Try again reads the
 * list in place: the prospect found as new closes the form on it; a read that finds nothing says so and keeps the hold;
 * a read that fails again keeps the line and Try again. The held line goes once the name changes.
 */
describe("Try again on an add whose read failed (sweep 2026-12-25)", () => {
  const row = (id: string, name: string) => ({ id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
  const listOf = (rows: unknown[]) => new Response(JSON.stringify({ prospects: rows, totals: { open: { count: rows.length, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
  function serve(third: "found" | "absent" | "fails") {
    // reads: the list reads after the add was pressed.
    const seen = { reads: 0, posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; late(); throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) {
        if (seen.posts === 0) return listOf([row("p0", "Globex")]);
        seen.reads += 1;
        if (seen.reads === 1 || third === "fails") throw new TypeError("Failed to fetch");
        return listOf(third === "found" ? [row("p0", "Globex"), row("p1", "Initech")] : [row("p0", "Globex")]);
      }
      return new Response(JSON.stringify({}));
    }));
    return seen;
  }
  async function add() {
    render(<RemotePipeline />);
    await screen.findByText("Globex");
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    return (await screen.findByText(/the list could not be read again\. Press Try again/)).closest("[role=alert]") as HTMLElement;
  }
  const addButton = () => screen.getByRole("button", { name: /Add to pipeline|Adding/ }) as HTMLButtonElement;

  it("finds the prospect: the form closes on it and says it was added", async () => {
    const seen = serve("found");
    const line = await add();
    expect(line.getAttribute("role")).toBe("alert");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The server did not answer, but “Initech” was added\./)).toBeTruthy();
    expect(screen.queryByLabelText("Prospect name")).toBeNull();
    expect(seen.posts).toBe(1);
  });

  it("a read that works but finds nothing: says so, keeps the form, and Add to pipeline again anyway sends the same name once more", async () => {
    const seen = serve("absent");
    const line = await add();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/the list read again does not show this prospect, so it was probably not added/)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
    const again = screen.getByRole("button", { name: "Add to pipeline again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(seen.posts).toBe(2));
  });

  it("a read that fails again keeps the line, the hold and Try again", async () => {
    const seen = serve("fails");
    const line = await add();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(seen.reads).toBe(2));
    const still = (await screen.findByText(/the list could not be read again\. Press Try again[^]*It still did not load\./)).closest("[role=alert]") as HTMLElement;
    await waitFor(() => expect((within(still).getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
    expect(addButton().disabled).toBe(true);
    fireEvent.click(addButton());
    expect(seen.posts).toBe(1);
  });

  it("the held line goes once the name changes", async () => {
    serve("fails");
    await add();
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech Ltd" } });
    expect(screen.queryByText(/The server did not answer, so the prospect may have been added/)).toBeNull();
    expect(addButton().disabled).toBe(false);
    // Back to the name sent: the hold and its line return.
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech" } });
    expect(screen.getByText(/the list could not be read again\. Press Try again/)).toBeTruthy();
    expect(addButton().disabled).toBe(true);
  });
});

/**
 * (sweep 2026-12-25) A read that worked and did not show the prospect held Add until the name changed, and the person may
 * want this name. Now the line says it was probably not added and the button reads "Add to pipeline again anyway". The
 * list from before is what tells a new prospect from an older one with the same name.
 */
describe("an add the list read again does not show (sweep 2026-12-25)", () => {
  const row = (id: string, name: string) => ({ id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
  const listOf = (rows: unknown[]) => new Response(JSON.stringify({ prospects: rows, totals: { open: { count: rows.length, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
  function serve(first: unknown[]) {
    const seen = { reads: 0, posts: 0, bodies: [] as unknown[] };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; seen.bodies.push(JSON.parse(String(init.body))); late(); throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) {
        seen.reads += 1;
        return listOf(first);
      }
      return new Response(JSON.stringify({}));
    }));
    return seen;
  }
  async function add() {
    render(<RemotePipeline />);
    await screen.findAllByText("Globex");
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
  }

  it("an Initech that was on screen before the press is an earlier one: not taken as this add", async () => {
    const seen = serve([row("p0", "Globex"), row("old", "Initech")]);
    await add();
    expect(await screen.findByText(/probably not added/)).toBeTruthy();
    expect(screen.queryByText(/“Initech” was added/)).toBeNull();
    expect(screen.getByLabelText("Prospect name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline again anyway" }));
    await waitFor(() => expect(seen.posts).toBe(2));
    expect(seen.bodies[1]).toEqual(seen.bodies[0]);
  });

  it("the line and the again-anyway button go once the name changes, and come back with it", async () => {
    serve([row("p0", "Globex")]);
    await add();
    expect(await screen.findByText(/probably not added/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech Ltd" } });
    expect(screen.queryByText(/probably not added/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add to pipeline" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Initech" } });
    expect(screen.getByText(/probably not added/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add to pipeline again anyway" })).toBeTruthy();
  });
});
