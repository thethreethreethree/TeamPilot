// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, 0508 (C-AI-26). Pinned: an agent that asks first says so; its waiting run shows what it would do
 * and, to its owner only, Approve / Decline, which post the decision; a decided run shows the decision; the editor
 * saves needs_approval only when ticked.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const AGENT = { id: "a1", name: "Gate", owner_id: "me", trigger: { kind: "call_linked" }, actions: [{ kind: "todo", title: "Send pricing" }], enabled: true, needs_approval: true };
const run = (id: number) => ({ id, agent_id: "a1", prospect_id: "d1", test: false, ok: true, skipped: "Waiting for approval", results: [{ kind: "todo", ok: true, detail: "Would add the to-do “Send pricing”." }], created_at: "2026-12-14T10:00:00Z" });
const stub = (data: Record<string, unknown>, posts: Array<Record<string, unknown>>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, skipped: null, results: [{ detail: "Added the to-do." }] }));
    }
    const u = String(url);
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify(data));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [{ id: "d1", name: "Acme" }] }));
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents, approval", () => {
  it("0558: a stage condition reads the stage's name today; without it, as saved", async () => {
    const at = (now?: string[]) => ({ ...AGENT, needs_approval: false, trigger: { kind: "call_linked", when: { stages: ["Demo"] } }, ...(now ? { when_stages_now: now } : {}) });
    stub({ agents: [at(["Product Demo"])], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Only when the deal is at Product Demo\./)).toBeTruthy();
    cleanup();
    stub({ agents: [at()], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Only when the deal is at Demo\./)).toBeTruthy();
  });
  it("an old waiting run still shows with Approve after six newer runs (review 2026-12-20)", async () => {
    const done = (id: number) => ({ ...run(id), skipped: null, results: [{ kind: "todo", ok: true, detail: `Ran ${id}.` }] });
    stub({ agents: [AGENT], runs: [done(20), done(19), done(18), done(17), done(16), done(15), run(3)], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Waiting for approval on Acme/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.queryByText("Ran 15.")).toBeNull(); // the five newest others, then no more
    expect(screen.getByText(/Ran 16\./)).toBeTruthy();
  });
  it("the owner approves a waiting run; what it would do is shown first", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ agents: [AGENT], runs: [run(7)], decisions: [], viewerId: "me" }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/asks its owner before acting/)).toBeTruthy();
    expect(await screen.findByText(/Waiting for approval on Acme: Would add the to-do “Send pricing”\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ decide: 7, decision: "approve" }));
    expect(await screen.findByText("Approved: Added the to-do.")).toBeTruthy();
  });
  it("a double click on Approve sends one request; the buttons wait while it runs", async () => {
    const posts: Array<Record<string, unknown>> = [];
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ ok: true, skipped: null, results: [{ detail: "Added the to-do." }] }));
      }
      const u = String(url);
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [AGENT], runs: [run(7)], decisions: [], viewerId: "me" }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [{ id: "d1", name: "Acme" }] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], stages: [], members: [], trackers: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    const approve = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(approve);
    await waitFor(() => expect((approve as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(approve);
    expect(posts).toHaveLength(1);
    release();
    expect(await screen.findByText("Approved: Added the to-do.")).toBeTruthy();
  });
  it("another manager sees it waiting with no buttons; a decided run shows its decision", async () => {
    stub({ agents: [{ ...AGENT, owner_id: "someone" }], runs: [run(7), run(8)], decisions: [{ run_id: 8, decision: "decline", actor_id: "someone", created_at: "x" }], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/\(its owner decides\)/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.getByText(/Declined on Acme/)).toBeTruthy();
  });
  it("approved but never ran: its owner sees Run it now; once a run approved it, nothing more", async () => {
    const posts: Array<Record<string, unknown>> = [];
    const decided = [{ run_id: 7, decision: "approve", actor_id: "me", created_at: "x" }];
    stub({ agents: [AGENT], runs: [run(7)], decisions: decided, viewerId: "me" }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/it didn.t run yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run it now" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ decide: 7, decision: "approve" }));
    cleanup();
    stub({ agents: [AGENT], runs: [{ ...run(9), skipped: null, approves_run: 7 }, run(7)], decisions: decided, viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/Approved on Acme/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run it now" })).toBeNull();
  });
  it("the editor saves needs_approval only when ticked", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ agents: [], runs: [], decisions: [], viewerId: "me" }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Gate" } });
    fireEvent.click(screen.getByRole("button", { name: "A new deal is added" }));
    fireEvent.click(screen.getByLabelText(/Ask me to approve each run/));
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "Gate", needs_approval: true }));
  });
  it("the buyer opening collateral is a trigger: it says what runs it, shows no stage fields, and saves just its kind (0606)", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ agents: [], runs: [], decisions: [], viewerId: "me" }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Opened" } });
    fireEvent.click(screen.getByRole("button", { name: "The buyer opens collateral sent from a deal" }));
    expect(screen.getByText(/presses Continue on a collateral link added to an email from a deal/)).toBeTruthy();
    expect(screen.getByText(/on a press that counts an open: a press by anyone signed in to your company, or past the 100 counted in an hour, never runs it/)).toBeTruthy();
    expect(screen.queryByLabelText("Stage")).toBeNull();
    // Review round 53: the twelve choices wrap, so none is cut off on a phone or tablet (the page can't scroll sideways).
    const row = screen.getByRole("group", { name: "When it runs" });
    expect(row.className).toContain("flex-wrap");
    expect(row.className).not.toContain("overflow-hidden");
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "Opened", trigger: { kind: "collateral_opened" } }));
  });
  it("a new deal as the trigger shows its own line, not the stage fields it never uses", async () => {
    stub({ agents: [], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.click(screen.getByRole("button", { name: "A new deal is added" }));
    expect(screen.getByText(/When a deal is added to the pipeline/)).toBeTruthy();
    expect(screen.queryByLabelText("Stage")).toBeNull();
  });
  it("a saved collateral-opened agent is described in words", async () => {
    stub({ agents: [{ ...AGENT, trigger: { kind: "collateral_opened" } }], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When the buyer opens collateral sent from a deal \(once per link\)/)).toBeTruthy();
  });
  it("?tab=agents (the waiting notice's link) opens Engage on Agents", async () => {
    stub({ agents: [AGENT], runs: [run(7)], decisions: [], viewerId: "me" }, []);
    window.history.pushState({}, "", "/dashboard/remote-sales/engage?tab=agents");
    render(<RemoteEngage />);
    await waitFor(() => expect(screen.getByRole("tab", { name: "Agents" }).getAttribute("aria-selected")).toBe("true"));
    expect(await screen.findByRole("button", { name: "Approve" })).toBeTruthy();
    window.history.pushState({}, "", "/");
  });
});
