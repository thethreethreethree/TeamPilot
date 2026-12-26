// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { AccountStepTodo, NO_DEAL, STEP_UNANSWERED, STEP_UNREAD, stepDeals } from "../AccountStepTodos";
import { AccountBrief, DealBrief } from "../DealBrief";
import { RemoteAccount } from "../RemoteAccount";

/**
 * C-CS-13 2026-12-26: an account brief's next step becomes a to-do on one of the account's deals, open first, won and
 * lost named with their status (review round 54). Pinned: one deal is named, several are a choice that falls back to the
 * first when the picked one goes; no deal offers nothing and says why; the deal's open to-dos are read first and a same-titled one is never made again; each answer says what
 * happened; a press the server did not answer holds the step behind a Check again that only reads; a failed read keeps
 * Add off behind a Try again that only reads; the title is cut at the route's 200.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Todo = { id: string; title: string; done: boolean };
type Call = { url: string; method: string; body: unknown };
function stub(opts: { todos?: () => Todo[] | "fail"; post?: () => Response | Promise<Response>; brief?: Record<string, unknown>; stale?: boolean; written?: Record<string, unknown>; account?: Record<string, unknown> }) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === "/api/coach/remote/accounts/a1" && opts.account) return new Response(JSON.stringify(opts.account));
    if (url.startsWith("/api/coach/remote/accounts/") && url.includes("/brief")) {
      if (method === "POST") return new Response(JSON.stringify({ brief: opts.written, briefId: 2, createdAt: "2026-12-26T10:00:00Z" }));
      return new Response(JSON.stringify({ available: true, brief: opts.brief, createdAt: "2026-12-12T10:00:00Z", stale: opts.stale ?? false }));
    }
    if (url.startsWith("/api/coach/remote/") && !url.startsWith("/api/coach/remote/prospects/")) return new Response("{}", { status: 404 });
    if (method === "GET") {
      const t = (opts.todos ?? (() => []))();
      return t === "fail" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ todos: t }));
    }
    return (opts.post ?? (() => new Response(JSON.stringify({ ok: true, taskId: "t9" }))))();
  }));
  return calls;
}
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST");
const reads = (calls: Call[]) => calls.filter((c) => c.method === "GET" && c.url.startsWith("/api/coach/remote/prospects/"));
const D1 = { id: "d1", name: "Renewal 2027" };
const D3 = { id: "d3", name: "Expansion" };
const STEP = "Follow up with legal";
const addBtn = () => screen.getByRole("button", { name: /Add as a to-do|Add again anyway|Checking…|Adding…/ }) as HTMLButtonElement;
const cite = { sessionId: "s1", seq: 4, atMs: 65_000 };
const BRIEF = { standing: "Renewing.", happened: [], risks: [], next: [{ text: STEP, cites: [cite] }, { text: "Send the SOC 2 report", cites: [cite] }] };

describe("AccountBrief next steps as to-dos", () => {
  it("with one open deal each step says which deal it goes on, with no choice", async () => {
    stub({ brief: BRIEF });
    render(<AccountBrief accountId="a1" deals={[D1]} />);
    await screen.findByText(STEP);
    expect(screen.getAllByRole("button", { name: "Add as a to-do" })).toHaveLength(2);
    expect(screen.getAllByText("on Renewal 2027")).toHaveLength(2);
    expect(screen.queryByRole("combobox", { name: "Deal for this step" })).toBeNull();
    expect(screen.queryByText(NO_DEAL)).toBeNull();
  });
  it("with no deal nothing is offered and one line under the next steps (only) says why", async () => {
    stub({ brief: { ...BRIEF, happened: [{ text: "Wants SSO.", cites: [cite] }], risks: [{ text: "Budget was cut.", cites: [cite] }] } });
    render(<AccountBrief accountId="a1" deals={[]} />);
    await screen.findByText(STEP);
    expect(screen.queryByRole("button", { name: "Add as a to-do" })).toBeNull();
    expect(screen.getAllByText(NO_DEAL)).toHaveLength(1);
  });
  it("without the deals given (no page passed them) the account brief is as before", async () => {
    stub({ brief: BRIEF });
    render(<AccountBrief accountId="a1" />);
    await screen.findByText(STEP);
    expect(screen.queryByRole("button", { name: "Add as a to-do" })).toBeNull();
    expect(screen.queryByText(NO_DEAL)).toBeNull();
  });
  it("the deal brief keeps its own Add as to-do and never shows the account's controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ available: true, brief: BRIEF, briefId: 1, steps: {}, createdAt: "2026-12-12T10:00:00Z" }))));
    render(<DealBrief dealId="d1" addTodo={async () => null} />);
    await screen.findByText(STEP);
    expect(screen.getAllByRole("button", { name: "Add as to-do" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Add as a to-do" })).toBeNull();
    expect(screen.queryByText(NO_DEAL)).toBeNull();
  });
  it("a step added stays added beside the other step, and a fresh brief's step in that place does not inherit it", async () => {
    stub({ brief: BRIEF, stale: true, written: { standing: "Renewing.", happened: [], risks: [], next: [{ text: "Send the SOC 2 report", cites: [cite] }] } });
    render(<AccountBrief accountId="a1" deals={[D1]} />);
    await screen.findByText(STEP);
    fireEvent.click(screen.getAllByRole("button", { name: "Add as a to-do" })[0]!);
    expect((await screen.findByRole("status")).textContent).toBe("Added to Renewal 2027's to-dos.");
    expect(screen.getAllByRole("button", { name: "Add as a to-do" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Write a fresh brief/ }));
    await waitFor(() => expect(screen.queryByText(STEP)).toBeNull());
    expect(screen.getAllByRole("button", { name: "Add as a to-do" })).toHaveLength(1);
    expect(screen.queryByText("Added to Renewal 2027's to-dos.")).toBeNull();
  });
  it("the account page offers every deal, open first, won and lost named with their status", async () => {
    const deal = (id: string, name: string, status: string) => ({ id, name, status, stage_label: null, amount: null, close_date: null, last_call_at: null, next_call_date: null });
    stub({ brief: { ...BRIEF, next: [{ text: STEP, cites: [cite] }] }, account: { account: { id: "a1", name: "Acme" }, deals: [deal("w1", "Acme 2025", "won"), deal("o1", "Acme renewal", "open"), deal("l1", "Pilot", "lost")], contacts: [], timeline: [] } });
    render(<RemoteAccount id="a1" />);
    const sel = (await screen.findByRole("combobox", { name: "Deal for this step" })) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Acme renewal", "Acme 2025 (won)", "Pilot (lost)"]);
    expect(sel.value).toBe("o1");
  });
  it("the account page with no deal says to-dos live on one", async () => {
    stub({ brief: BRIEF, account: { account: { id: "a1", name: "Acme" }, deals: [], contacts: [], timeline: [] } });
    render(<RemoteAccount id="a1" />);
    expect(await screen.findByText(NO_DEAL)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add as a to-do" })).toBeNull();
  });
});

describe("stepDeals", () => {
  it("puts open deals first, keeps the list's order otherwise, and names the status of the rest", () => {
    expect(stepDeals([{ id: "w", name: "W", status: "won" }, { id: "o1", name: null, status: "open" }, { id: "l", name: "L", status: "lost" }, { id: "o2", name: "O2", status: "open" }])).toEqual([
      { id: "o1", name: "A deal", status: null },
      { id: "o2", name: "O2", status: null },
      { id: "w", name: "W", status: "won" },
      { id: "l", name: "L", status: "lost" },
    ]);
  });
});

describe("AccountStepTodo", () => {
  it("a won deal is named with its status beside it, and the lines name the deal alone", async () => {
    const calls = stub({});
    render(<AccountStepTodo text={STEP} deals={[{ id: "w1", name: "Acme 2025", status: "won" }]} />);
    expect(screen.getByText("on Acme 2025 (won)")).toBeTruthy();
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Added to Acme 2025's to-dos.");
    expect(posts(calls)[0]!.url).toBe("/api/coach/remote/prospects/w1");
  });
  it("with several deals the select picks where it goes, and a reload that drops the picked deal falls back to the first", async () => {
    const calls = stub({});
    const { rerender } = render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    const sel = screen.getByRole("combobox", { name: "Deal for this step" }) as HTMLSelectElement;
    fireEvent.change(sel, { target: { value: "d3" } });
    expect(sel.value).toBe("d3");
    rerender(<AccountStepTodo text={STEP} deals={[D1, { id: "d4", name: "Upsell" }]} />);
    expect((screen.getByRole("combobox", { name: "Deal for this step" }) as HTMLSelectElement).value).toBe("d1");
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Added to Renewal 2027's to-dos.");
    expect(posts(calls)[0]!.url).toBe("/api/coach/remote/prospects/d1");
  });
  it("adds on the picked deal and says so", async () => {
    const calls = stub({});
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for this step" }), { target: { value: "d3" } });
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Added to Expansion's to-dos.");
    expect(reads(calls).map((c) => c.url)).toEqual(["/api/coach/remote/prospects/d3"]);
    expect(posts(calls)).toEqual([{ url: "/api/coach/remote/prospects/d3", method: "POST", body: { action: "todo", title: STEP, due: null } }]);
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("an open to-do with the same title (trimmed, any case) is never made again", async () => {
    const calls = stub({ todos: () => [{ id: "t1", title: "  follow UP with legal ", done: false }] });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Already a to-do on Renewal 2027.");
    expect(posts(calls)).toHaveLength(0);
  });
  it("a finished to-do with the same title does not stop a new one", async () => {
    const calls = stub({ todos: () => [{ id: "t1", title: STEP, done: true }, { id: "t2", title: "Something else", done: false }] });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Added to Renewal 2027's to-dos.");
    expect(posts(calls)).toHaveLength(1);
  });
  it("the server's refusal is shown in its own words and Add stays available", async () => {
    stub({ post: () => new Response(JSON.stringify({ error: "This deal's rep is no longer on the team. Move the deal, or pick who the to-do is for." }), { status: 409 }) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toBe("This deal's rep is no longer on the team. Move the deal, or pick who the to-do is for.");
    expect(addBtn().disabled).toBe(false);
  });
  it("a refusal with no words says it couldn't add", async () => {
    stub({ post: () => new Response("{}", { status: 400 }) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't add the to-do.");
  });
  it("no answer holds the step; Check again only reads and marks it added when the deal shows it", async () => {
    let landed = false;
    const calls = stub({ todos: () => (landed ? [{ id: "t9", title: STEP, done: false }] : []), post: () => new Response("<html>bad gateway</html>", { status: 502 }) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(STEP_UNANSWERED);
    expect(addBtn().disabled).toBe(true);
    landed = true;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByRole("status")).textContent).toBe("Added to Renewal 2027's to-dos.");
    expect(posts(calls)).toHaveLength(1);
    expect(reads(calls)).toHaveLength(2);
  });
  it("no answer, then a Check again that doesn't find it offers Add again anyway, which reads before adding", async () => {
    let n = 0;
    const calls = stub({ post: () => (n++ === 0 ? Promise.reject(new TypeError("network")) : new Response(JSON.stringify({ ok: true, taskId: "t2" }))) });
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for this step" }), { target: { value: "d3" } });
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toBe(STEP_UNANSWERED);
    // Held on the deal the press went to: no select meanwhile.
    expect(screen.queryByRole("combobox", { name: "Deal for this step" })).toBeNull();
    expect(screen.getByText("on Expansion")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const again = await screen.findByRole("button", { name: "Add again anyway" });
    expect(screen.getByRole("status").textContent).toBe("Expansion's open to-dos don't show this step, so it can be added again.");
    expect(posts(calls)).toHaveLength(1);
    fireEvent.click(again);
    expect((await screen.findByText("Added to Expansion's to-dos.")).getAttribute("role")).toBe("status");
    expect(posts(calls).map((c) => c.url)).toEqual(["/api/coach/remote/prospects/d3", "/api/coach/remote/prospects/d3"]);
    expect(reads(calls)).toHaveLength(3);
  });
  it("a Check again whose read fails keeps the step held and offers Try again, which only reads", async () => {
    let fail = true;
    let first = true;
    const calls = stub({
      todos: () => {
        if (first) { first = false; return []; }
        return fail ? "fail" : [{ id: "t9", title: STEP, done: false }];
      },
      post: () => new Response("", { status: 504 }),
    });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    await screen.findByText(STEP_UNANSWERED);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(STEP_UNREAD);
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([STEP_UNANSWERED, expect.stringContaining(STEP_UNREAD)]);
    expect(addBtn().disabled).toBe(true);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("status")).textContent).toBe("Added to Renewal 2027's to-dos.");
    expect(posts(calls)).toHaveLength(1);
  });
  it("a failed read says so, adds nothing, and keeps Add off until a Try again read works", async () => {
    let fail = true;
    const calls = stub({ todos: () => (fail ? "fail" : []) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    const line = await screen.findByRole("alert");
    expect(line.textContent).toContain(STEP_UNREAD);
    expect(addBtn().disabled).toBe(true);
    expect(posts(calls)).toHaveLength(0);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/It still did not load/)).toBeTruthy());
    expect(addBtn().disabled).toBe(true);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(addBtn().disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(calls)).toHaveLength(0);
    expect(reads(calls)).toHaveLength(3);
  });
  it("a Try again read that shows the title marks it already a to-do", async () => {
    let fail = true;
    const calls = stub({ todos: () => (fail ? "fail" : [{ id: "t1", title: STEP, done: false }]) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    await screen.findByRole("alert");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("status")).textContent).toBe("Already a to-do on Renewal 2027.");
    expect(posts(calls)).toHaveLength(0);
  });
  it("a read that isn't the to-do list counts as failed, never as none", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => ((init?.method ?? "GET") === "GET" ? new Response(JSON.stringify({ prospect: {} })) : new Response(JSON.stringify({ ok: true })))));
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("alert")).textContent).toContain(STEP_UNREAD);
  });
  it("picking another deal after a failed read frees Add for that deal", async () => {
    const calls = stub({ todos: () => "fail" });
    render(<AccountStepTodo text={STEP} deals={[D1, D3]} />);
    fireEvent.click(addBtn());
    await screen.findByRole("alert");
    expect(addBtn().disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for this step" }), { target: { value: "d3" } });
    expect(addBtn().disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(calls)).toHaveLength(0);
  });
  it("a step longer than the route's 200 is cut at 200, and that is the title compared", async () => {
    const long = `${"a".repeat(199)}BCDEFG`;
    const calls = stub({});
    render(<AccountStepTodo text={long} deals={[D1]} />);
    fireEvent.click(addBtn());
    await screen.findByRole("status");
    const title = (posts(calls)[0]!.body as { title: string }).title;
    expect(title).toHaveLength(200);
    expect(title).toBe(`${"a".repeat(199)}B`);
  });
  it("a step longer than 200 whose cut title is already a to-do is not added", async () => {
    const long = `${"a".repeat(199)}BCDEFG`;
    const calls = stub({ todos: () => [{ id: "t1", title: `${"a".repeat(199)}b`, done: false }] });
    render(<AccountStepTodo text={long} deals={[D1]} />);
    fireEvent.click(addBtn());
    expect((await screen.findByRole("status")).textContent).toBe("Already a to-do on Renewal 2027.");
    expect(posts(calls)).toHaveLength(0);
  });
  it("while a press is checking and adding, Add is off so it can't be pressed twice", async () => {
    let release: (r: Response) => void = () => {};
    const calls = stub({ post: () => new Promise<Response>((res) => { release = res; }) });
    render(<AccountStepTodo text={STEP} deals={[D1]} />);
    fireEvent.click(addBtn());
    await screen.findByRole("button", { name: "Adding…" });
    expect(addBtn().disabled).toBe(true);
    fireEvent.click(addBtn());
    release(new Response(JSON.stringify({ ok: true, taskId: "t1" })));
    await screen.findByRole("status");
    expect(posts(calls)).toHaveLength(1);
  });
});
