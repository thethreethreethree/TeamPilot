// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Adding a prospect whose answer is lost (2026-12-24): the deal may exist, so the form says so, keeps what was typed and
 * reads the list again, where a refusal with a sentence still says that sentence.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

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
        if (answer === "throw") throw new TypeError("Failed to fetch");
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
    expect((await screen.findByText(NO_ANSWER)).getAttribute("role")).toBe("alert");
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
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") throw new TypeError("Failed to fetch");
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
    expect(await screen.findByText(/^The server did not answer, so the prospect may have been added, and the list could not be read again\. Press Try again to read it, and check it before adding it again\./)).toBeTruthy();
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
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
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
    return screen.findByText(/the list could not be read again\. Press Try again/);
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

  it("a read that works but finds nothing: says the list was read again and keeps the hold and the form", async () => {
    serve("absent");
    const line = await add();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The list has been read again and it is not there yet/)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
    expect(addButton().disabled).toBe(true);
  });

  it("a read that fails again keeps the line, the hold and Try again", async () => {
    const seen = serve("fails");
    const line = await add();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(seen.reads).toBe(2));
    const still = screen.getByText(/the list could not be read again\. Press Try again/);
    await waitFor(() => expect((within(still).getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
    expect(addButton().disabled).toBe(true);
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
 * (sweep 2026-12-25, review round 40) A read that worked and did not show the prospect said "check it in a moment", but
 * nothing reads the list again by itself. Its line now offers Try again too: a prospect found as new closes the form.
 */
describe("Try again on an add the list read again does not show (sweep 2026-12-25)", () => {
  const row = (id: string, name: string) => ({ id, repId: "r", name, organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
  const listOf = (rows: unknown[]) => new Response(JSON.stringify({ prospects: rows, totals: { open: { count: rows.length, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
  function serve(second: "found" | "absent") {
    const seen = { reads: 0, posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) {
        if (seen.posts === 0) return listOf([row("p0", "Globex")]);
        seen.reads += 1;
        return listOf(seen.reads >= 2 && second === "found" ? [row("p0", "Globex"), row("p1", "Initech")] : [row("p0", "Globex")]);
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
    return screen.findByText(/it is not there yet: press Try again to read it once more, or change the name to add it again\./);
  }

  it("Try again finds the prospect: the form closes on it and says it was added", async () => {
    const seen = serve("found");
    const line = await add();
    expect(screen.queryByText(/in a moment/)).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The server did not answer, but “Initech” was added\./)).toBeTruthy();
    expect(screen.queryByLabelText("Prospect name")).toBeNull();
    expect(seen.posts).toBe(1);
    // The read after the add, then Try again's; closing the form on it reads the list once more.
    expect(seen.reads).toBeGreaterThanOrEqual(2);
  });

  it("Try again that still does not find it keeps the line, the hold and Try again", async () => {
    const seen = serve("absent");
    const line = await add();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(seen.reads).toBe(2));
    const still = screen.getByText(/it is not there yet: press Try again/);
    await waitFor(() => expect((within(still).getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Initech");
    expect((screen.getByRole("button", { name: /Add to pipeline|Adding/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
