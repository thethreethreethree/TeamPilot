import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-60 (2027-01-02): the "a deal turns at risk" agent trigger. Pinned: it fires on an open deal dealRisk judges at
 * risk today whose newest earlier snapshot held another level; never on a deal already at risk, one with no earlier
 * snapshot, one not at risk today, or a closed one; once per deal and earlier snapshot day; and only for its own kind.
 */
const st = vi.hoisted(() => ({ companies: [{ id: "co1", timezone: "UTC" }, { id: "co2", timezone: null }] as unknown[], doneCount: 0, claims: [] as unknown[], claimSet: new Set<string>(), stored: [] as unknown[], dupOnce: false, deals: {} as Record<string, unknown[] | null>, upserts: [] as unknown[][], runs: [] as unknown[], agents: [] as unknown[], ran: [] as unknown[], asked: [] as unknown[], people: [] as unknown[], stageList: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async (_db: unknown, _r: unknown, o: { companyId: string }) => (st.asked.push(o), o.companyId in st.deals ? st.deals[o.companyId] : [])) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, pid: string, test: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { ok: true, skipped: "Already done", results: [], acted: false };
    st.ran.push({ agent: agent.id, pid, test, fireKey: on.fireKey });
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { atRiskFireKey, atRiskFires, newestLevelPerDeal, runRevenueDaily } from "../daily";

const DAY = "2026-11-27";
const FAIL = { agents: false, prior: false };
const NOW = new Date("2026-11-27T12:00:00Z");
const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: "2026-12-01", closeDate: null, lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null, ...o });
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "range"]) q[m] = () => q;
    let cols = "";
    q.select = (c: string) => ((cols = c), q);
    q.range = (f: number) => (table === "deal_warning_snapshots" && FAIL.prior && cols.includes("level")) ? Promise.resolve({ data: null, error: { message: "snapshots down" } }) : (table === "agents" && FAIL.agents) ? Promise.resolve({ data: null, error: { message: "agents down" } }) : Promise.resolve({ data: f > 0 ? [] : table === "companies" ? st.companies : table === "agents" ? st.agents : table === "agent_fires" ? st.claims : table === "deal_warning_snapshots" ? st.stored : table === "profiles" ? st.people : [], error: null });
    // the "already recorded today?" count
    q.maybeSingle = async () => ({ data: table === "deal_stage_lists" ? st.stageList : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "profiles" ? st.people : null, count: table === "deal_warning_snapshots" ? st.doneCount : 0, error: null });
    q.insert = async (rows: unknown) => {
      if (table === "agent_fires") {
        // One insert of several rows is all or nothing, as Postgres does it (cross-exam round 79).
        const ks = (Array.isArray(rows) ? rows : [rows]).map((r: { agent_id: string; fire_key: string }) => `${r.agent_id}|${r.fire_key}`);
        if (ks.some((k) => st.claimSet.has(k))) return { error: { code: "23505", message: "dup" } };
        for (const k of ks) st.claimSet.add(k);
        return { error: null };
      }
      if (st.dupOnce && Array.isArray(rows)) {
        st.dupOnce = false;
        return { error: { code: "23505", message: "dup" } };
      }
      st.upserts.push(Array.isArray(rows) ? rows : [rows]);
      return { error: null };
    };
    return q;
  },
} as never;
beforeEach(() => {
  FAIL.agents = false;
  FAIL.prior = false;
  st.deals = {};
  st.companies = [{ id: "co1", timezone: "UTC" }, { id: "co2", timezone: null }];
  st.doneCount = 0;
  st.claims = [];
  st.claimSet = new Set();
  st.stored = [];
  st.dupOnce = false;
  st.upserts = [];
  st.runs = [];
  st.agents = [];
  st.ran = [];
  st.asked = [];
  st.people = [];
  st.stageList = null;
});


const YDAY = "2026-11-26";
// Two serious warnings: no next call and a close date that passed.
const risky = (id: string, o: Record<string, unknown> = {}) => deal(id, { nextCallDate: null, closeDate: "2026-11-20", ...o });
const agent = { id: "ag", company_id: "co1", owner_id: "m", name: "At risk", trigger: { kind: "deal_at_risk" as const }, actions: [] };
const prior = (rows: Array<[string, string, string | null]>) => newestLevelPerDeal(rows.map(([prospect_id, day, level]) => ({ prospect_id, day, level })));

describe("newestLevelPerDeal", () => {
  it("keeps each deal's newest day, whatever the order", () => {
    const m = prior([["a", "2026-11-24", "at_risk"], ["a", "2026-11-26", "ok"], ["a", "2026-11-25", "watch"], ["b", "2026-11-25", null]]);
    expect(m.get("a")).toEqual({ day: "2026-11-26", level: "ok" });
    expect(m.get("b")).toEqual({ day: "2026-11-25", level: null });
  });
});

describe("atRiskFires", () => {
  it("fires on a deal at risk today that the last snapshot held at another level", () => {
    const fires = atRiskFires([agent], [risky("w"), risky("o"), risky("n")] as never, DAY, new Set(), prior([["w", YDAY, "watch"], ["o", YDAY, "ok"], ["n", YDAY, null]]));
    expect(fires.map((f) => [f.prospectId, f.fireKey])).toEqual([["w", atRiskFireKey("w", YDAY)], ["o", atRiskFireKey("o", YDAY)], ["n", atRiskFireKey("n", YDAY)]]);
    expect(atRiskFireKey("w", YDAY)).toBe(`atrisk:w:${YDAY}`);
  });
  it("leaves out a deal already at risk, one with no earlier snapshot, one with only today's, one not at risk, and a closed one", () => {
    const deals = [risky("already"), risky("fresh"), risky("today"), deal("fine"), risky("won", { status: "won" })] as never;
    const p = prior([["already", YDAY, "at_risk"], ["today", DAY, "ok"], ["fine", YDAY, "ok"], ["won", YDAY, "ok"]]);
    expect(atRiskFires([agent], deals, DAY, new Set(), p)).toEqual([]);
  });
  it("skips a fire already claimed, and runs only its own kind", () => {
    const quiet = { ...agent, id: "q", trigger: { kind: "deal_gone_quiet" as const } };
    const p = prior([["w", YDAY, "watch"]]);
    expect(atRiskFires([agent, quiet], [risky("w")] as never, DAY, new Set([`ag|${atRiskFireKey("w", YDAY)}`]), p)).toEqual([]);
    expect(atRiskFires([quiet], [risky("w")] as never, DAY, new Set(), p)).toEqual([]);
  });
  it("judges with the company's limits, as the board does", () => {
    // Close date passed and quiet for 10 days: quiet counts only under a 7-day limit, and one warning alone is "watch".
    const d = deal("q", { closeDate: "2026-11-20", lastCallAt: "2026-11-17T00:00:00Z" });
    const p = prior([["q", YDAY, "watch"]]);
    expect(atRiskFires([agent], [d] as never, DAY, new Set(), p)).toEqual([]);
    expect(atRiskFires([agent], [d] as never, DAY, new Set(), p, { quietDays: 7, ghostedDays: 7, minContacts: 2, fewContactsAfterDays: 14, closeWindowDays: 30 })).toHaveLength(1);
  });
});

describe("runRevenueDaily with an at-risk agent", () => {
  it("runs it once on the deal that turned, and a second run the same night acts on nothing", async () => {
    st.companies = [{ id: "co1", timezone: "UTC" }];
    st.agents = [agent];
    st.deals = { co1: [risky("turned"), risky("still")] };
    st.stored = [{ prospect_id: "turned", day: YDAY, level: "watch", reasons: [] }, { prospect_id: "still", day: YDAY, level: "at_risk", reasons: [] }];
    const r = await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([{ agent: "ag", pid: "turned", test: false, fireKey: `atrisk:turned:${YDAY}` }]);
    expect(r.fired).toBe(1);
    expect(r.failedCompanies).toBe(0);
    const again = await runRevenueDaily(admin, NOW);
    expect(st.ran).toHaveLength(1);
    expect(again.fired).toBe(0);
  });
  it("also takes today's key for the turn it acts on, so a save later the same day can't act on it again (cross-exam rounds 78 and 79)", async () => {
    st.companies = [{ id: "co1", timezone: "UTC" }];
    st.agents = [agent];
    st.deals = { co1: [risky("turned")] };
    st.stored = [{ prospect_id: "turned", day: YDAY, level: "watch", reasons: [] }];
    await runRevenueDaily(admin, NOW);
    expect(st.claimSet.has(`ag|${atRiskFireKey("turned", DAY)}`)).toBe(true);
    expect(st.claimSet.has(`ag|${atRiskFireKey("turned", YDAY)}`)).toBe(true);
  });
  it("a failed read of the earlier snapshots runs the other date agents, writes no snapshots, and leaves the company to a later slot", async () => {
    st.companies = [{ id: "co1", timezone: "UTC" }];
    const close = { ...agent, id: "cl", trigger: { kind: "close_date_near" as const, days: 7 } };
    st.agents = [agent, close];
    st.deals = { co1: [risky("turned"), deal("soon", { closeDate: "2026-11-30" })] };
    st.stored = [{ prospect_id: "turned", day: YDAY, level: "watch", reasons: [] }];
    FAIL.prior = true;
    const r = await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([{ agent: "cl", pid: "soon", test: false, fireKey: "close:soon:2026-11-30:7" }]);
    expect(r.failedCompanies).toBe(1);
    expect(r.snapshots).toBe(0);
    expect(st.upserts).toEqual([]);
  });
});
