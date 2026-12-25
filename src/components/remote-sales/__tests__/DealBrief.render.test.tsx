// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { DealBrief } from "../DealBrief";

/**
 * The deal brief (0374; Gong F20.3, F20.4). Pinned: each point links the call line it rests on; a next step becomes a
 * to-do once; a stale brief offers a fresh one; a failed read says so.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const BRIEF = {
  standing: "Waiting on the CFO.",
  happened: [{ text: "Asked for a March start.", cites: [{ sessionId: "s1", seq: 4, atMs: 65_000 }] }],
  risks: [],
  next: [{ text: "Send the pricing sheet.", cites: [{ sessionId: "s1", seq: 9, atMs: null }] }],
};

/** A fake server: the brief (id 7) with its step decisions; POSTs to /steps append a decision and answer with the steps. */
function serve(steps: Record<number, unknown> | null = {}, opts: { stepStatus?: number; elsewhere?: Record<number, unknown> } = {}, dates: Record<string, string> = { s1: new Date().toISOString() }) {
  const posts: Array<Record<string, unknown>> = [];
  let cur = steps;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // The step check before a to-do is made: the server's state now (opts.elsewhere = decided in another tab since load).
    if (String(u).includes("/brief/steps?briefId=7")) {
      if (opts.elsewhere) cur = { ...(cur ?? {}), ...opts.elsewhere };
      return new Response(JSON.stringify({ steps: cur }));
    }
    if (String(u).endsWith("/brief/steps")) {
      const b = JSON.parse(String(init!.body)) as Record<string, unknown>;
      posts.push(b);
      if ((opts.stepStatus ?? 200) !== 200) return new Response(JSON.stringify({ error: "This step is already a to-do." }), { status: opts.stepStatus });
      const at = "2026-12-06T10:00:00Z";
      cur = { ...(cur ?? {}), [Number(b.step)]: b.decision === "reopened" ? { state: "open", taskId: null, actorId: "u1", at } : { state: b.decision, taskId: b.taskId ?? null, actorId: "u1", at } };
      return new Response(JSON.stringify({ steps: cur }));
    }
    return new Response(JSON.stringify({ available: true, brief: BRIEF, briefId: 7, steps: cur, callDates: dates, createdAt: "2026-11-27T10:00:00Z", stale: false }));
  }));
  return posts;
}

describe("DealBrief", () => {
  it("cites each point's call line; adding a next step makes the to-do and records it on the step", async () => {
    const posts = serve();
    const addTodo = vi.fn(async () => "t1");
    render(<DealBrief dealId="d1" addTodo={addTodo} />);
    expect(await screen.findByText("Waiting on the CFO.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "[1:05]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=65");
    expect(screen.getByRole("link", { name: "[line 9]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(screen.queryByRole("button", { name: /fresh brief/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Add as to-do/ }));
    expect(await screen.findByText("Added as a to-do")).toBeTruthy();
    expect(addTodo).toHaveBeenCalledWith("Send the pricing sheet.");
    expect(posts).toEqual([{ briefId: 7, step: 0, decision: "added", taskId: "t1" }]);
    expect(screen.queryByRole("button", { name: /Add as to-do/ })).toBeNull();
  });
  // Review fix: a step added in another tab since this panel loaded gets no second to-do.
  it("a step added elsewhere since loading is not made a to-do again", async () => {
    const posts = serve({}, { elsewhere: { 0: { state: "added", taskId: "t9", actorId: "u2", at: "2026-12-06T10:00:00Z" } } });
    const addTodo = vi.fn(async () => "t1");
    render(<DealBrief dealId="d1" addTodo={addTodo} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add as to-do/ }));
    expect(await screen.findByText("This step is already a to-do.")).toBeTruthy();
    expect(screen.getByText("Added as a to-do")).toBeTruthy();
    expect(addTodo).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
  });
  it("after a reload, a step already added shows as added — no second 'Add' (R20a)", async () => {
    serve({ 0: { state: "added", taskId: "t1", actorId: "u1", at: "2026-12-05T10:00:00Z" } });
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => "t2")} />);
    expect(await screen.findByText("Added as a to-do")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add as to-do/ })).toBeNull();
  });
  it("Not doing is recorded and can be undone; a failed to-do records nothing", async () => {
    const posts = serve();
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not doing" }));
    expect(await screen.findByText(/Not doing ·/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: /Add as to-do/ })).toBeTruthy();
    expect(posts.map((p) => p.decision)).toEqual(["declined", "reopened"]);
    fireEvent.click(screen.getByRole("button", { name: /Add as to-do/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Add as to-do/ })).toBeTruthy());
    expect(posts.length).toBe(2);
  });
  it("refused: when the decisions can't be read, it says so and offers no buttons; a refused decision shows the reason", async () => {
    serve(null);
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => "t1")} />);
    expect(await screen.findByText(/Couldn.t read what was decided on these steps/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add as to-do/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Not doing" })).toBeNull();
    cleanup();
    serve({}, { stepStatus: 409 });
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => "t1")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not doing" }));
    expect(await screen.findByText("This step is already a to-do.")).toBeTruthy();
  });
  it("a stale brief says so and offers a fresh one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, brief: BRIEF, stale: true }))));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    expect(await screen.findByText(/calls changed since this brief/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Write a fresh brief/ })).toBeTruthy();
  });
  it("with a time frame picked, a stale brief says it covers other calls, not that the calls changed (review 2026-12-20)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, brief: BRIEF, stale: true }))));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    const pick = (await screen.findByLabelText("Calls the brief reads")) as HTMLSelectElement;
    await screen.findByText(/calls changed since this brief/);
    fireEvent.change(pick, { target: { value: "30" } });
    expect(await screen.findByText(/different set of calls than this time frame holds/)).toBeTruthy();
    expect(screen.queryByText(/calls changed since this brief/)).toBeNull();
  });
  it("a failed read is said, not shown as no brief", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    expect(await screen.findByText(/Couldn.t load this deal.s brief/)).toBeTruthy();
  });
  it("R20b: a next step says which call it came from; one from a call over two weeks old says to check it", async () => {
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    serve({}, {}, { s1: old });
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    expect(await screen.findByText(/from the .* call \(over 2 weeks ago — check it still stands\)/)).toBeTruthy();
    cleanup();
    serve({}, {}, { s1: new Date().toISOString() });
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    expect(await screen.findByText(/· from the .* call$/)).toBeTruthy();
    expect(screen.queryByText(/over 2 weeks ago/)).toBeNull();
  });
});

describe("the brief's time frame (C-AI-05)", () => {
  it("reads the newest calls by default; a picked frame reloads and writes with ?window=, and steps use the same frame", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      urls.push(`${init?.method ?? "GET"} ${u}`);
      if (String(u).includes("/brief/steps")) return new Response(JSON.stringify({ steps: {} }));
      if (init?.method === "POST") return new Response(JSON.stringify({ brief: BRIEF, briefId: 8, steps: {}, createdAt: "2026-12-13T10:00:00Z" }));
      return new Response(JSON.stringify({ available: true, brief: null }));
    }));
    render(<DealBrief dealId="d1" addTodo={async () => "t1"} />);
    const pick = (await screen.findByLabelText("Calls the brief reads")) as HTMLSelectElement;
    expect(pick.value).toBe("all");
    expect([...pick.options].map((o) => o.text)).toEqual(["Newest calls", "Last 30 days", "Last 90 days", "Last 6 months"]);
    expect(urls).toEqual(["GET /api/coach/remote/prospects/d1/brief"]);
    fireEvent.change(pick, { target: { value: "30" } });
    await waitFor(() => expect(urls).toContain("GET /api/coach/remote/prospects/d1/brief?window=30"));
    fireEvent.click(await screen.findByRole("button", { name: /Write a brief/ }));
    await waitFor(() => expect(urls).toContain("POST /api/coach/remote/prospects/d1/brief?window=30"));
    fireEvent.click(await screen.findByRole("button", { name: /Add as a to-do|Add/ }));
    await waitFor(() => expect(urls).toContain("GET /api/coach/remote/prospects/d1/brief/steps?window=30&briefId=8"));
    await waitFor(() => expect(urls).toContain("POST /api/coach/remote/prospects/d1/brief/steps?window=30"));
  });
  it("a brief written for one frame doesn't replace the frame picked while it was writing (Accounts review 2026-12-21)", async () => {
    let releaseWrite: (() => void) | null = null;
    const body = (standing: string) => JSON.stringify({ available: true, brief: { ...BRIEF, standing, next: [] }, briefId: 8, steps: {}, callDates: {} });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST") {
        await new Promise<void>((r) => (releaseWrite = r)); // the write is slow
        return new Response(body("Written for newest calls."));
      }
      if (url.includes("window=90")) return new Response(body("Ninety-day brief."));
      // Stale, so Write is offered.
      return new Response(JSON.stringify({ ...JSON.parse(body("Newest-calls brief.")), stale: true }));
    }));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => null)} />);
    await screen.findByText("Newest-calls brief.");
    fireEvent.click(screen.getByRole("button", { name: /Write a fresh brief/ }));
    await waitFor(() => expect(releaseWrite).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Calls the brief reads"), { target: { value: "90" } });
    await screen.findByText("Ninety-day brief.");
    releaseWrite!();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Ninety-day brief.")).toBeTruthy();
    expect(screen.queryByText("Written for newest calls.")).toBeNull();
  });

  it("a decision on a brief a newer one replaced reads the new brief here and says so, never to reload the page", async () => {
    const NEW = { ...BRIEF, next: [{ text: "Book the CFO call.", cites: [{ sessionId: "s1", seq: 11, atMs: null }] }] };
    let briefReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/brief/steps")) return new Response(JSON.stringify({ error: "A newer brief replaced this one.", replaced: true }), { status: 409 });
      briefReads += 1;
      const b = briefReads === 1 ? { brief: BRIEF, briefId: 7 } : { brief: NEW, briefId: 8 };
      return new Response(JSON.stringify({ available: true, ...b, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-11-27T10:00:00Z", stale: false }));
    }));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => "t1")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not doing" }));
    expect(await screen.findByText("A newer brief replaced this one and is shown now. Its steps are below.")).toBeTruthy();
    expect(await screen.findByText(/Book the CFO call/)).toBeTruthy();
    expect(screen.queryByText(/Send the pricing sheet/)).toBeNull();
    expect(screen.queryByText(/reload/i)).toBeNull();
  });

  it("the step check before a to-do, on a replaced brief, reads the new brief and makes no to-do", async () => {
    let briefReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("/brief/steps?briefId=")) return new Response(JSON.stringify({ error: "A newer brief replaced this one.", replaced: true }), { status: 409 });
      briefReads += 1;
      return new Response(JSON.stringify({ available: true, brief: BRIEF, briefId: 7 + briefReads, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-11-27T10:00:00Z", stale: false }));
    }));
    const addTodo = vi.fn(async () => "t1");
    render(<DealBrief dealId="d1" addTodo={addTodo} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add as to-do/ }));
    expect(await screen.findByText("A newer brief replaced this one and is shown now. Its steps are below.")).toBeTruthy();
    expect(addTodo).not.toHaveBeenCalled();
    expect(briefReads).toBe(2);
  });

  it("a to-do made, then the brief found replaced as it is marked: says the to-do was added and the new brief is shown", async () => {
    let briefReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("/brief/steps?briefId=")) return new Response(JSON.stringify({ steps: {} }));
      if (String(u).endsWith("/brief/steps")) return new Response(JSON.stringify({ error: "A newer brief replaced this one.", replaced: true }), { status: 409 });
      briefReads += 1;
      return new Response(JSON.stringify({ available: true, brief: BRIEF, briefId: 7 + briefReads, steps: {}, callDates: { s1: new Date().toISOString() }, createdAt: "2026-11-27T10:00:00Z", stale: false }));
    }));
    render(<DealBrief dealId="d1" addTodo={vi.fn(async () => "t1")} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add as to-do/ }));
    expect(await screen.findByText("The to-do was added. A newer brief replaced this one and is shown now, so its steps may offer it again.")).toBeTruthy();
    expect(briefReads).toBe(2);
  });
});
