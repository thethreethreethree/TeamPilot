import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-PLAT-03 — the company agent policy enforced where actions run (runAgent). Pinned: a blocked step is never
 * run and is recorded in words; an allowed step beside it still runs; every step blocked is one plain sentence; a
 * waiting kind sends the run down the existing approval path even when the agent doesn't ask for approval, and approving it
 * runs the allowed steps; a policy that can't be read acts on nothing and uses up no fire.
 */
const st = vi.hoisted(() => ({
  policy: null as Record<string, unknown> | null,
  policyErr: false,
  run: { id: 7, agent_id: "a1", prospect_id: "d1", session_id: null, tracker_id: null, skipped: "Waiting for approval", test: false } as Record<string, unknown> | null,
  agentRow: null as Record<string, unknown> | null,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: vi.fn() }));
import { approveRun, runAgent, WAITING, type AgentRow } from "../agents";
import { POLICY_NONE, POLICY_UNREAD } from "../agentPolicy";

const deal = { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Demo", amount: 5000 };
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "contains", "order"]) q[m] = () => q;
    q.limit = () => (table === "company_agent_policies" ? Promise.resolve(st.policyErr ? { data: null, error: { code: "57014", message: "timeout" } } : { data: st.policy ? [st.policy] : [], error: null }) : q);
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? deal : table === "agent_runs" ? st.run : table === "agents" ? st.agentRow : table === "profiles" ? { full_name: "Dana Rep", status: "active" } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent: AgentRow = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Follow up", trigger: { kind: "call_linked" }, actions: [{ kind: "todo", title: "Send pricing" }, { kind: "webhook" }], needs_approval: false };
const rows = (t: string) => st.inserts.filter((i) => i.table === t).map((i) => i.row);
const claim = () => {
  const fn = vi.fn(async () => true);
  return fn;
};
beforeEach(() => {
  st.policy = null;
  st.policyErr = false;
  st.run = { id: 7, agent_id: "a1", prospect_id: "d1", session_id: null, tracker_id: null, skipped: WAITING, test: false };
  st.agentRow = { ...agent };
  st.inserts = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the company agent policy at run time (C-PLAT-03)", () => {
  it("no policy: both steps run, as before", async () => {
    const r = await runAgent(admin, agent, "d1", false);
    expect(r.results.map((x) => x.ok)).toEqual([true, true]);
    expect(rows("tasks")).toHaveLength(1);
    expect(rows("webhook_deliveries")).toHaveLength(0); // the mock lists no endpoint; the step still ran ("No webhook listens")
    expect(r.results[1]!.detail).toBe("No webhook listens for agent.ran.");
  });
  it("a blocked step is never run and is recorded in words; the allowed step beside it runs", async () => {
    st.policy = { blocked_actions: ["webhook"], approval_actions: [], set_by: "adm", created_at: "t" };
    const r = await runAgent(admin, agent, "d1", false);
    expect(rows("tasks")).toHaveLength(1);
    expect(r.results).toEqual([
      expect.objectContaining({ kind: "todo", ok: true }),
      { kind: "webhook", ok: false, detail: "Not done: your company's agent policy doesn't let agents send webhooks to other systems." },
    ]);
    expect(rows("agent_runs")[0]).toMatchObject({ ok: false, skipped: null });
  });
  it("the blocked kind is the one refused: blocking to-dos stops the to-do and lets the webhook run", async () => {
    st.policy = { blocked_actions: ["todo"], approval_actions: [], set_by: "adm", created_at: "t" };
    const r = await runAgent(admin, agent, "d1", false);
    expect(rows("tasks")).toHaveLength(0);
    expect(r.results[0]).toMatchObject({ kind: "todo", ok: false });
    expect(r.results[1]).toMatchObject({ kind: "webhook", ok: true });
  });
  it("every step blocked: nothing runs, one plain sentence, and the fire is claimed (the policy was in force)", async () => {
    st.policy = { blocked_actions: ["todo", "webhook"], approval_actions: [], set_by: "adm", created_at: "t" };
    const c = claim();
    const r = await runAgent(admin, agent, "d1", false, { fireKey: "k1", claim: c });
    expect(r.skipped).toBe(POLICY_NONE);
    expect(c).toHaveBeenCalledTimes(1);
    expect(rows("tasks")).toHaveLength(0);
    expect(rows("agent_runs")).toEqual([expect.objectContaining({ ok: false, skipped: POLICY_NONE, fire_key: "k1" })]);
  });
  it("a waiting kind makes the run wait even though the agent doesn't ask; nothing acts and the owner is told", async () => {
    st.policy = { blocked_actions: [], approval_actions: ["todo"], set_by: "adm", created_at: "t" };
    const r = await runAgent(admin, agent, "d1", false);
    expect(r.skipped).toBe(WAITING);
    expect(rows("tasks")).toHaveLength(0);
    expect(rows("manager_notifications")).toEqual([expect.objectContaining({ recipient_id: "mgr", payload: expect.objectContaining({ waiting: true }) })]);
  });
  it("a kind that doesn't wait leaves the run acting at once", async () => {
    st.policy = { blocked_actions: [], approval_actions: ["set_category"], set_by: "adm", created_at: "t" };
    const r = await runAgent(admin, agent, "d1", false);
    expect(r.skipped).toBeNull();
    expect(rows("tasks")).toHaveLength(1);
  });
  it("a waiting run lists a blocked step as not done, beside what it would do", async () => {
    st.policy = { blocked_actions: ["webhook"], approval_actions: ["todo"], set_by: "adm", created_at: "t" };
    await runAgent(admin, agent, "d1", false);
    expect(rows("agent_runs")[0]).toMatchObject({
      skipped: WAITING,
      results: [{ kind: "todo", ok: true, detail: "Would add the to-do “Send pricing”." }, { kind: "webhook", ok: false, detail: expect.stringMatching(/^Not done: your company's agent policy/) }],
    });
  });
  it("approving a run the policy made wait runs the allowed step, and still not the blocked one", async () => {
    st.policy = { blocked_actions: ["webhook"], approval_actions: ["todo"], set_by: "adm", created_at: "t" };
    const r = await approveRun(admin, "co1", 7);
    expect(r).toMatchObject({ skipped: null });
    expect(rows("tasks")).toHaveLength(1);
    expect(rows("agent_runs")[0]).toMatchObject({ approves_run: 7 });
  });
  it("a policy that can't be read acts on nothing and claims nothing, so the event can come back", async () => {
    st.policyErr = true;
    const c = claim();
    const r = await runAgent(admin, agent, "d1", false, { fireKey: "k1", claim: c });
    expect(r.skipped).toBe(POLICY_UNREAD);
    expect(c).not.toHaveBeenCalled();
    expect(rows("tasks")).toHaveLength(0);
    expect(rows("agent_runs")[0]).not.toHaveProperty("fire_key");
  });
  it("a test run says a step is blocked and that a waiting step would wait, changing nothing", async () => {
    st.policy = { blocked_actions: ["webhook"], approval_actions: ["todo"], set_by: "adm", created_at: "t" };
    const r = await runAgent(admin, agent, "d1", true);
    expect(rows("tasks")).toHaveLength(0);
    expect(r.results[0]!.detail).toMatch(/would wait for the owner's approval first \(your company's agent policy\)/);
    expect(r.results[1]).toMatchObject({ ok: false, detail: expect.stringMatching(/^Not done/) });
  });
});
