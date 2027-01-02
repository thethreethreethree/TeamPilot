import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-60 "continuously" (2027-01-02): a deal's at-risk agents are checked when the deal is saved, not only at night.
 * Pinned: a save that turns an open deal at risk (against its newest snapshot up to today, review round 76) runs the agent once; the same turn
 * seen again (another save, or the night run) claims the same fire key and acts no more; no earlier snapshot, an earlier
 * snapshot already at risk, a deal not at risk now, or no at-risk agent: nothing runs; a failed read acts on nothing.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  deal: null as unknown,
  snapshots: [] as unknown[],
  claims: new Set<string>(),
  ran: [] as Array<{ agent: string; pid: string; fireKey: string }>,
  fail: null as string | null,
  snapQuery: [] as Array<[string, unknown]>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async () => (st.fail === "deal" ? null : st.deal ? [st.deal] : [])) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, pid: string, _t: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { ok: true, skipped: "Already done", results: [], acted: false };
    st.ran.push({ agent: agent.id, pid, fireKey: on.fireKey });
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { atRiskFireKey, runAtRiskAgentsNow } from "../daily";

const NOW = new Date("2026-11-27T12:00:00Z");
const res = (table: string) => {
  if (st.fail === table) return { data: null, error: { message: `${table} down` } };
  if (table === "agents") return { data: st.agents, error: null };
  if (table === "deal_warning_snapshots") return { data: st.snapshots, error: null };
  if (table === "deal_warning_limits") return { data: [], error: null };
  return { data: [], error: null };
};
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "is", "gte", "limit", "in"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => (table === "deal_warning_snapshots" && st.snapQuery.push([c, v]), q);
    q.lte = (c: string, v: unknown) => (table === "deal_warning_snapshots" && st.snapQuery.push([`lte:${c}`, v]), q);
    q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res(table));
    q.maybeSingle = async () => ({ data: table === "companies" ? { timezone: "UTC" } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r(res(table));
    q.insert = async (arg: { agent_id: string; fire_key: string } | Array<{ agent_id: string; fire_key: string }>) => {
      const ks = (Array.isArray(arg) ? arg : [arg]).map((row) => `${row.agent_id}|${row.fire_key}`);
      if (ks.some((k) => st.claims.has(k))) return { error: { code: "23505", message: "dup" } };
      for (const k of ks) st.claims.add(k);
      return { error: null };
    };
    return q;
  },
} as never;
const agent = (id: string, kind = "deal_at_risk") => ({ id, company_id: "co1", owner_id: "m1", name: id, trigger: { kind }, actions: [{ kind: "notify", to: "rep" }], needs_approval: false });
// At risk today: no next call and a close date already passed (two reasons).
const atRisk = { id: "d1", repId: "r1", name: "d1", status: "open", amount: 100, nextCallDate: null, closeDate: "2026-11-20", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null };
const fine = { ...atRisk, nextCallDate: "2026-12-01", closeDate: "2026-12-20" };
const run = () => runAtRiskAgentsNow(admin, { companyId: "co1", prospectId: "d1" }, NOW);

beforeEach(() => {
  st.agents = [agent("a1"), agent("other", "deal_gone_quiet")];
  st.deal = atRisk;
  st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
  st.claims = new Set();
  st.ran = [];
  st.fail = null;
  st.snapQuery = [];
});

describe("runAtRiskAgentsNow (C-AI-60)", () => {
  it("a save that turns the deal at risk runs its at-risk agent once, under the night run's fire key", async () => {
    expect(await run()).toEqual({ acted: 1 });
    expect(st.ran).toEqual([{ agent: "a1", pid: "d1", fireKey: atRiskFireKey("d1", "2026-11-26") }]);
    // This deal's snapshots up to and including today are read.
    expect(st.snapQuery).toEqual(expect.arrayContaining([["prospect_id", "d1"], ["company_id", "co1"], ["lte:day", "2026-11-27"]]));
    // Saved again, or the night run: the same key, no second action.
    expect(await run()).toEqual({ acted: 0 });
    expect(st.ran).toHaveLength(1);
  });
  it("no snapshot, or one already at risk: nothing runs", async () => {
    st.snapshots = [];
    expect(await run()).toEqual({ acted: 0 });
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "at_risk" }];
    expect(await run()).toEqual({ acted: 0 });
    expect(st.ran).toEqual([]);
  });
  it("a deal not at risk now, a closed deal, or no at-risk agent: nothing runs", async () => {
    st.deal = fine;
    expect(await run()).toEqual({ acted: 0 });
    st.deal = { ...atRisk, status: "won" };
    expect(await run()).toEqual({ acted: 0 });
    st.deal = atRisk;
    st.agents = [agent("other", "deal_gone_quiet")];
    expect(await run()).toEqual({ acted: 0 });
    expect(st.ran).toEqual([]);
  });
  it.each(["agents", "deal", "deal_warning_snapshots", "deal_warning_limits"])("a failed %s read acts on nothing and answers null", async (what) => {
    st.fail = what;
    expect(await run()).toBeNull();
    expect(st.ran).toEqual([]);
  });
});
