import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0508 (C-AI-26) — agents that wait for their owner's approval. Pinned: a real run acts on nothing, records what it
 * would do as "Waiting for approval" and tells the owner; a test run is a test as before; approveRun runs the actions
 * on the deal as it is now and records the run it approves; a run that isn't waiting, or a retired agent, runs nothing;
 * an approved run whose conditions no longer hold is recorded, not silent.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Demo", amount: 5000 } as Record<string, unknown>,
  run: { id: 7, agent_id: "a1", prospect_id: "d1", session_id: null, tracker_id: null, skipped: "Waiting for approval", test: false } as Record<string, unknown> | null,
  agentRow: null as Record<string, unknown> | null,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  failOn: null as string | null,
  dealErr: false,
  claimTaken: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: vi.fn() }));
import { approveRun, runAgent, WAITING, type AgentRow } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order"]) q[m] = () => q;
    q.maybeSingle = async () => (table === "remote_prospects_current" && st.dealErr ? { data: null, error: { message: "boom" } } : { data: table === "remote_prospects_current" ? st.deal : table === "agent_runs" ? st.run : table === "agents" ? st.agentRow : table === "profiles" ? { full_name: "Dana Rep", status: "active" } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      if (table === "agent_fires" && st.claimTaken) return Object.assign(Promise.resolve({ error: { code: "23505", message: "dupe" } }), { select: () => ({}) });
      st.inserts.push({ table, row });
      const error = st.failOn === table ? { message: "boom" } : null;
      return Object.assign(Promise.resolve({ error }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent: AgentRow = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Gate", trigger: { kind: "call_linked" }, actions: [{ kind: "todo", title: "Send pricing" }], needs_approval: true };
const rows = (t: string) => st.inserts.filter((i) => i.table === t).map((i) => i.row);
beforeEach(() => {
  st.deal = { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Demo", amount: 5000 };
  st.run = { id: 7, agent_id: "a1", prospect_id: "d1", session_id: null, tracker_id: null, skipped: WAITING, test: false };
  st.agentRow = { ...agent };
  st.inserts = [];
  st.failOn = null;
  st.dealErr = false;
  st.claimTaken = false;
});

describe("agents that wait for approval (0508)", () => {
  it("a real run acts on nothing: it records what it would do as waiting and tells the owner", async () => {
    const r = await runAgent(admin, agent, "d1", false);
    expect(r.skipped).toBe(WAITING);
    expect(r.acted).toBe(false); // waiting is not acting (the nightly count)
    expect(st.inserts.map((i) => i.table).sort()).toEqual(["agent_runs", "manager_notifications"]);
    expect(rows("agent_runs")).toEqual([expect.objectContaining({ skipped: WAITING, ok: true, results: [{ kind: "todo", ok: true, detail: "Would add the to-do “Send pricing”." }] })]);
    expect(rows("manager_notifications")).toEqual([expect.objectContaining({ recipient_id: "mgr", type: "agent_ran", payload: expect.objectContaining({ waiting: true, deal_id: "d1", agent_name: "Gate" }) })]);
  });
  it("without needs_approval it acts as before; a test run is a test either way", async () => {
    await runAgent(admin, { ...agent, needs_approval: false }, "d1", false);
    expect(rows("agent_runs")[0]!.skipped).toBeNull();
    expect(rows("manager_notifications")).toEqual([]);
    st.inserts = [];
    const t = await runAgent(admin, agent, "d1", true);
    expect(t.skipped).toBeNull();
    expect(rows("agent_runs")[0]).toMatchObject({ test: true });
    expect(rows("manager_notifications")).toEqual([]);
  });
  it("approveRun runs the actions now and records the run it approves", async () => {
    const r = await approveRun(admin, "co1", 7);
    expect(r).not.toBe("not_found");
    const recorded = rows("agent_runs");
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ approves_run: 7, test: false });
    expect(recorded[0]!.skipped).toBeNull();
    expect(st.inserts.map((i) => i.table)).not.toEqual(["agent_runs"]); // the to-do action wrote something before the run record
    expect(rows("manager_notifications")).toEqual([]);
  });
  it("a tracker run's approval is recorded without the call and tracker, which stay on the waiting run (0381's index; review 2026-12-20)", async () => {
    st.run = { ...st.run!, session_id: "s1", tracker_id: "t1" };
    await approveRun(admin, "co1", 7);
    expect(rows("agent_runs")).toEqual([expect.objectContaining({ approves_run: 7, session_id: null, tracker_id: null })]);
  });
  it("a turned-off agent doesn't act on an approval; the approval stays for Run it now (review 2026-12-20)", async () => {
    st.agentRow = { ...agent, enabled: false };
    const r = await approveRun(admin, "co1", 7);
    expect(r).toMatchObject({ ok: false, skipped: expect.stringMatching(/turned off/) });
    expect(st.inserts).toEqual([]);
  });
  it("a to-do due in 0 days is due today, not undated (review 2026-12-20)", async () => {
    await runAgent(admin, { ...agent, needs_approval: false, actions: [{ kind: "todo", title: "Call today", due_days: 0 }] }, "d1", false);
    const todo = st.inserts.find((i) => i.table === "tasks")!;
    expect(String(todo.row.due_date)).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
  it("refused: a run that isn't waiting, a test run, or a retired agent runs nothing", async () => {
    st.run = { ...st.run!, skipped: null };
    expect(await approveRun(admin, "co1", 7)).toBe("not_found");
    st.run = { ...st.run!, skipped: WAITING, test: true };
    expect(await approveRun(admin, "co1", 7)).toBe("not_found");
    st.run = { ...st.run!, test: false };
    st.agentRow = null;
    expect(await approveRun(admin, "co1", 7)).toBe("not_found");
    st.run = null;
    expect(await approveRun(admin, "co1", 7)).toBe("not_found");
    expect(rows("agent_runs")).toEqual([]);
  });
  it("an approved run whose conditions no longer hold is recorded as not done", async () => {
    st.agentRow = { ...agent, trigger: { kind: "call_linked", when: { min_amount: 10000 } } };
    const r = await approveRun(admin, "co1", 7);
    expect(r).toMatchObject({ ok: false, skipped: expect.stringMatching(/Conditions not met/) });
    expect(rows("agent_runs")).toEqual([expect.objectContaining({ approves_run: 7, ok: false })]);
  });
  it("an approval runs once: it is claimed before any action, and a second run (double click, second tab) acts on nothing", async () => {
    await approveRun(admin, "co1", 7);
    expect(rows("agent_fires")).toEqual([{ agent_id: "a1", fire_key: "approve:7", company_id: "co1" }]);
    st.inserts = [];
    st.claimTaken = true;
    const again = await approveRun(admin, "co1", 7);
    expect(again).toMatchObject({ ok: false, skipped: expect.stringMatching(/already taken/) });
    expect(st.inserts).toEqual([]);
  });
  it("a failed read before acting doesn't use up the approval: no claim, and the run isn't marked as the approved one", async () => {
    st.dealErr = true;
    await approveRun(admin, "co1", 7);
    expect(rows("agent_fires")).toEqual([]);
    expect(rows("agent_runs")).toEqual([expect.objectContaining({ ok: false, skipped: "Couldn't read the deal." })]);
    expect(rows("agent_runs")[0]).not.toHaveProperty("approves_run");
  });
  it("a waiting run that couldn't be saved tells no one (the owner is never sent to approve nothing)", async () => {
    st.failOn = "agent_runs";
    await runAgent(admin, agent, "d1", false);
    expect(rows("manager_notifications")).toEqual([]);
  });
});
