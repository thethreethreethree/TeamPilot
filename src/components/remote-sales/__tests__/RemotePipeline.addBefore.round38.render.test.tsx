// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Cross-exam round 38, D3: when the pipeline's first read failed, the list from before an add was unknown, yet a
 * prospect by the same name in the list read after a lost add was taken as proof it "was added". Now it is held and
 * said. Also covered (supervisor round 38): a read after a lost add that a newer read replaced resolves to SUPERSEDED,
 * and the line says to check the list without claiming it was or could not be read.
 */
const nav = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.search) }));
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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); nav.search = ""; });
const totals = { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } };
const OLD_ACME = { id: "old-acme", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null };
const BETA = { id: "p1", repId: "r", name: "Beta", organization: null, status: "open", stageLabel: null, source: null, amount: 100, nextCallDate: "2026-12-01", nextCallTime: "15:30", lastCallAt: null, callCount: 0, createdAt: "2026-11-01T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null };
const list = (prospects: unknown[]) => new Response(JSON.stringify({ prospects, totals, viewerId: "r" }));

function serve(read: (n: number) => Promise<Response> | Response) {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; late(); throw new TypeError("Failed to fetch"); }
    if (url.startsWith("/api/coach/remote/prospects")) { seen.reads += 1; return read(seen.reads); }
    return new Response(JSON.stringify({}));
  }));
  return seen;
}
const add = () => screen.getByRole("button", { name: /^(Add to pipeline|Adding…)$/ }) as HTMLButtonElement;

describe("adding a prospect when the list from before is unknown (round 38)", () => {
  it("a same-named prospect whose time cannot be read is not taken as proof: the form stays and says it may be an earlier one", async () => {
    const seen = serve((n) => (n === 1 ? new Response("{}", { status: 503 }) : list([OLD_ACME])));
    render(<RemotePipeline />);
    await screen.findAllByText(/Couldn.t load the pipeline/);
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(add());
    expect(await screen.findByText(/shows a prospect by this name, but the list from before could not be read, so it may be this add or an earlier one\./)).toBeTruthy();
    expect(screen.queryByText(/“Acme” was added/)).toBeNull();
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Acme");
    expect(seen.posts).toBe(1);
  });

  it("the list from before never loaded: a same-named prospect made since the press is this add", async () => {
    serve((n) => (n === 1 ? new Response("{}", { status: 503 }) : list([{ ...OLD_ACME, id: "new-acme", createdAt: new Date().toISOString() }])));
    render(<RemotePipeline />);
    await screen.findAllByText(/Couldn.t load the pipeline/);
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(add());
    expect(await screen.findByText(/The server did not answer, but “Acme” was added\./)).toBeTruthy();
  });

  it("the list from before never loaded: a same-named prospect made long before the press is an earlier one", async () => {
    const seen = serve((n) => (n === 1 ? new Response("{}", { status: 503 }) : list([{ ...OLD_ACME, createdAt: "2020-01-01T00:00:00Z" }])));
    render(<RemotePipeline />);
    await screen.findAllByText(/Couldn.t load the pipeline/);
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(add());
    expect(await screen.findByText(/it was added before this press, so this press probably did not add it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline again anyway" }));
    await waitFor(() => expect(seen.posts).toBe(2));
  });

  // "fetch": the add's read is replaced while its request is out; "body": while its answer's body is being read. load()
  // checks after each, and either way the read resolves to SUPERSEDED.
  it.each(["fetch", "body"] as const)("a read after a lost add that a newer read replaced (while its %s was out) says to check the list, not that it was or could not be read", async (where) => {
    nav.search = "p=p1";
    let releaseHeld: () => void = () => {};
    const seen = { posts: 0, reads: 0, detailPosts: 0, heldAt: 0, held: false };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; late(); throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects/p1") && init?.method === "POST") { seen.detailPosts += 1; return new Response(JSON.stringify({ ok: true })); }
      if (url.startsWith("/api/coach/remote/prospects/p1")) return new Response(JSON.stringify({ prospect: { id: "p1", name: "Beta", organization: null, status: "open", stage_label: null, amount: 100, next_call_date: "2026-12-01", next_call_time: "15:30" }, calls: [], todos: [] }));
      if (url.startsWith("/api/coach/remote/prospects")) {
        seen.reads += 1;
        // The first read after the lost add is the add's own read: it is held until a newer one has run.
        if (seen.posts === 1 && !seen.held) {
          seen.held = true;
          seen.heldAt = seen.reads;
          if (where === "body") {
            const body = { prospects: [BETA], totals, viewerId: "r" };
            return { ok: true, status: 200, json: () => new Promise((r) => { releaseHeld = () => r(body); }) } as unknown as Response;
          }
          await new Promise<void>((r) => { releaseHeld = r; });
        }
        return list([BETA]);
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RemotePipeline />);
    const time = (await screen.findByLabelText("Next call time")) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(add());
    await waitFor(() => expect(seen.held).toBe(true));
    // A change on the open deal reads the pipeline again while the add's read is still out: that read is the newer one.
    fireEvent.change(time, { target: { value: "09:00" } });
    fireEvent.blur(time);
    await waitFor(() => expect(seen.detailPosts).toBe(1));
    await waitFor(() => expect(seen.reads).toBeGreaterThan(seen.heldAt));
    await act(async () => { releaseHeld(); });
    expect(await screen.findByText(/^The server did not answer, so the prospect may have been added\. A newer read of the list replaced the one that would show it: press Try again to read it\. Add to pipeline waits until then, so it is not added twice\./)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(screen.queryByText(/read again does not show/)).toBeNull();
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Acme");
    expect(add().disabled).toBe(true);
    expect(seen.posts).toBe(1);
  });
});
