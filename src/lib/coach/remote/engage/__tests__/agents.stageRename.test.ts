import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * An agent's "only when the deal is at stage X" condition follows a renamed stage (review 2026-12-20), the way its stage
 * trigger has since 0450: the saved name and the deal's stage are compared by rss_stage_key. A failed key read falls back
 * to comparing names; a different stage is still not met.
 */
const st = vi.hoisted(() => ({
  keys: {} as Record<string, string>,
  keyErr: false,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  deal: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Product Demo", amount: 5000 } as Record<string, unknown>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: vi.fn() }));
import { runAgent, unmetCondition, type AgentRow } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? st.deal : table === "agents" ? { created_at: "2026-12-01T00:00:00Z" } : table === "profiles" ? { full_name: "Dana", status: "active" } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "t1" }, error: null }) }) });
    };
    return q;
  },
  rpc: async (fn: string, args: { p_label?: string }) =>
    fn === "rss_stage_key" ? (st.keyErr ? { data: null, error: { message: "boom" } } : { data: st.keys[String(args.p_label)] ?? `name:${String(args.p_label).toLowerCase()}`, error: null }) : { data: true, error: null },
} as never;
const agent: AgentRow = { id: "a1", company_id: "co1", owner_id: "mgr", name: "At demo", trigger: { kind: "call_linked", when: { stages: ["Demo"] } }, actions: [{ kind: "todo", title: "Send pricing" }] };
const acted = () => st.inserts.some((i) => i.table === "tasks");
beforeEach(() => {
  st.keys = { Demo: "stage-7", "Product Demo": "stage-7" }; // "Demo" was renamed "Product Demo": the same stage
  st.keyErr = false;
  st.inserts = [];
  st.deal = { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Product Demo", amount: 5000 };
});

describe("stage condition after a rename", () => {
  it("a deal at the renamed stage meets the condition and the agent acts", async () => {
    await runAgent(admin, agent, "d1", false);
    expect(acted()).toBe(true);
  });
  it("a deal at a different stage doesn't", async () => {
    st.deal = { ...st.deal, stage_label: "Proposal" };
    st.keys = { ...st.keys, Proposal: "stage-9" };
    await runAgent(admin, agent, "d1", false);
    expect(acted()).toBe(false);
  });
  it("a failed key read compares names, as before", async () => {
    st.keyErr = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runAgent(admin, agent, "d1", false);
    expect(acted()).toBe(false); // "Product Demo" is not the name "Demo"
    st.deal = { ...st.deal, stage_label: "demo " };
    await runAgent(admin, agent, "d1", false);
    expect(acted()).toBe(true);
  });
  it("unmetCondition: stage_met decides when given; no stage is never met", () => {
    expect(unmetCondition({ stages: ["Demo"] }, { amount: null, rep_id: "r", stage_label: "Product Demo", stage_met: true })).toBeNull();
    expect(unmetCondition({ stages: ["Demo"] }, { amount: null, rep_id: "r", stage_label: "Demo", stage_met: false })).toMatch(/not Demo/);
    expect(unmetCondition({ stages: ["Demo"] }, { amount: null, rep_id: "r", stage_label: null, stage_met: true })).toMatch(/no stage/);
  });
});
