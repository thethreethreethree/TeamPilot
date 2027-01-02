import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-60 accounts (2027-01-02): the nightly run acts on "an account turns Disengaging" agents. Pinned: an account the
 * accounts list's rule judges Disengaging acts once, through its biggest open deal, and not again the next night in the
 * same quiet spell; an account with a recent call doesn't; a failed read of the account calls leaves the company to a
 * later slot while the other date agents still run.
 */
const st = vi.hoisted(() => ({ deals: [] as unknown[], agents: [] as unknown[], claimSet: new Set<string>(), claims: [] as unknown[], calls: [] as unknown[], ran: [] as unknown[], callsFail: false, rpcAsked: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async (_db: unknown, _r: unknown, o: { companyId: string }) => (o.companyId === "co1" ? st.deals : [])) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, pid: string, _t: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { ok: true, skipped: "Already done", results: [], acted: false };
    st.ran.push({ agent: agent.id, pid, fireKey: on.fireKey });
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { runRevenueDaily } from "../daily";

const NOW = new Date("2026-11-27T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: "2026-12-01", closeDate: null, lastCallAt: daysAgo(40), createdAt: daysAgo(200), nextTodo: null, accountId: "acc1", lastReplyAt: null, ...o });
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt"]) b[m] = () => b;
  b.range = (f: number) => Promise.resolve({ data: f > 0 ? [] : table === "companies" ? [{ id: "co1", timezone: "UTC" }] : table === "agents" ? st.agents : table === "agent_fires" ? [...st.claimSet].map((k) => ({ agent_id: k.split("|")[0], fire_key: k.split("|")[1], created_at: NOW.toISOString() })) : [], error: null });
  b.maybeSingle = async () => ({ data: null, error: null });
  b.then = (r: (v: unknown) => unknown) => r({ data: null, count: 0, error: null });
  b.insert = async (rows: unknown) => {
    if (table === "agent_fires") {
      const ks = (Array.isArray(rows) ? rows : [rows]).map((r: { agent_id: string; fire_key: string }) => `${r.agent_id}|${r.fire_key}`);
      if (ks.some((k) => st.claimSet.has(k))) return { error: { code: "23505", message: "dup" } };
      for (const k of ks) st.claimSet.add(k);
    }
    return { error: null };
  };
  return b;
};
const admin = {
  from: q,
  rpc: (name: string, args: { p_accounts: string[] }) => {
    st.rpcAsked.push({ name, args });
    const b: Record<string, unknown> = {};
    b.order = () => b;
    b.range = (f: number) => Promise.resolve(st.callsFail ? { data: null, error: { message: "activity down" } } : { data: f > 0 ? [] : st.calls, error: null });
    return b;
  },
} as never;
const acctAgent = { id: "aq", company_id: "co1", owner_id: "m", name: "Account quiet", trigger: { kind: "account_disengaging" as const }, actions: [] };
const call = (acc: string, n: number, sid: string) => ({ account_id: acc, session_id: sid, call_at: daysAgo(n) });

beforeEach(() => {
  st.deals = [];
  st.agents = [];
  st.claimSet = new Set();
  st.calls = [];
  st.ran = [];
  st.callsFail = false;
  st.rpcAsked = [];
});

describe("nightly run: an account turns Disengaging", () => {
  it("acts once through the account's biggest open deal, and not again the next night in the same quiet spell", async () => {
    st.agents = [acctAgent];
    st.deals = [deal("small", { amount: 50 }), deal("big", { amount: 900 }), deal("lost", { status: "lost", amount: 5000 })];
    st.calls = [call("acc1", 45, "c1"), call("acc1", 60, "c2")];
    const r = await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([{ agent: "aq", pid: "big", fireKey: `acctquiet:acc1:${daysAgo(45)}` }]);
    expect(r.fired).toBe(1);
    expect(r.failedCompanies).toBe(0);
    expect(st.rpcAsked).toEqual([{ name: "rss_account_activity_calls", args: { p_accounts: ["acc1"] } }]);
    await runRevenueDaily(admin, new Date(NOW.getTime() + 86_400_000));
    expect(st.ran).toHaveLength(1);
  });
  it("an account with a two-way call in the last 30 days, or only one earlier call, doesn't act", async () => {
    st.agents = [acctAgent];
    st.deals = [deal("d1"), deal("d2", { accountId: "acc2" })];
    st.calls = [call("acc1", 10, "c1"), call("acc1", 60, "c2"), call("acc1", 70, "c3"), call("acc2", 45, "c4")];
    await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([]);
  });
  it("a logged customer reply in the last 30 days keeps the account from acting", async () => {
    st.agents = [acctAgent];
    st.deals = [deal("d1", { lastReplyAt: daysAgo(5) })];
    st.calls = [call("acc1", 45, "c1"), call("acc1", 60, "c2")];
    await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([]);
  });
  it("a failed read of the account calls runs the other date agents and leaves the company to a later slot", async () => {
    st.agents = [acctAgent, { ...acctAgent, id: "cd", trigger: { kind: "close_date_near", days: 3 } }];
    st.deals = [deal("d1", { closeDate: "2026-11-29" })];
    st.callsFail = true;
    const r = await runRevenueDaily(admin, NOW);
    expect(st.ran.map((x) => (x as { agent: string }).agent)).toEqual(["cd"]);
    expect(r.failedCompanies).toBe(1);
  });
  it("no account agent: the account calls aren't read", async () => {
    st.agents = [{ ...acctAgent, id: "cd", trigger: { kind: "close_date_near", days: 3 } }];
    st.deals = [deal("d1")];
    await runRevenueDaily(admin, NOW);
    expect(st.rpcAsked).toEqual([]);
  });
});
