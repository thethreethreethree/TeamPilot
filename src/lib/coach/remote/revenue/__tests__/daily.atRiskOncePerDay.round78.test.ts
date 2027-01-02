import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 78: a deal's at-risk agent acts at most once per company day. Two saves racing over one turn while the
 * night writes today's snapshot, and a night retry that stores today's snapshot after the night acted, both meet on
 * today's key (claimAtRiskTurn, one insert with the turn's key; cross-exam round 79), so one acts.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  deal: null as unknown,
  snapshots: [] as Array<{ prospect_id: string; day: string; level: string; read_at?: string }>,
  // Each claim's database time (cross-exam round 80).
  claims: new Map<string, string>(),
  now: "",
  fireKey: null as string[] | null,
  ran: [] as Array<{ fireKey: string }>,
  q: { lte: null as string | null, gte: null as string | null, asc: false },
  tzFail: false,
  tz: "America/New_York",
  claimError: null as string | null,
  failKey: null as string | null, // an insert holding this key fails (as a timeout would), storing none of its rows
  hook: null as null | (() => Promise<void>),
}));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async () => [st.deal]) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, _agent: unknown, _pid: string, _t: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (st.hook) { const h = st.hook; st.hook = null; await h(); }
    if (!(await on.claim())) return { acted: false };
    st.ran.push({ fireKey: on.fireKey });
    return { acted: true };
  }),
}));
import { atRiskDayKey, atRiskFireKey, atRiskFires, claimAtRiskTurn, newestLevelPerDeal, runAtRiskAgentsNow } from "../daily";

// The snapshot query honours its bounds and its order, so a read that drops one picks a different row.
const snapRows = () =>
  st.snapshots
    .filter((r) => (st.q.lte ? r.day <= st.q.lte : true) && (st.q.gte ? r.day >= st.q.gte : true))
    .sort((a, b) => (st.q.asc ? a.day.localeCompare(b.day) : b.day.localeCompare(a.day)))
    .slice(0, 1);
const res = (table: string) => {
  if (table === "agents") return { data: st.agents, error: null };
  if (table === "deal_warning_snapshots") return { data: snapRows(), error: null };
  if (table === "agent_fires") return { data: [...st.claims].filter(([k]) => (st.fireKey ?? []).some((f) => k.endsWith(`|${f}`))).map(([k, at]) => ({ agent_id: k.split("|")[0], fire_key: k.slice(k.indexOf("|") + 1), created_at: at })), error: null };
  return { data: [], error: null };
};
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "lt", "in"]) q[m] = () => q;
    q.eq = (c: string, v: string) => (table === "agent_fires" && c === "fire_key" && (st.fireKey = [v]), q);
    // The save reads the day keys of the snapshot's day and the next (cross-exam round 81).
    q.in = (c: string, v: string[]) => (table === "agent_fires" && c === "fire_key" && (st.fireKey = v), q);
    q.order = (c: string, o?: { ascending?: boolean }) => {
      if (table === "deal_warning_snapshots" && c === "day") st.q.asc = o?.ascending !== false;
      return q;
    };
    q.lte = (_c: string, v: string) => (table === "deal_warning_snapshots" && (st.q.lte = v), q);
    q.gte = (_c: string, v: string) => (table === "deal_warning_snapshots" && (st.q.gte = v), q);
    q.range = async (f: number) => (f > 0 ? { data: [], error: null } : res(table));
    q.maybeSingle = async () =>
      table === "companies" && st.tzFail ? { data: null, error: { message: "companies down" } } : { data: table === "companies" ? { timezone: st.tz } : null, error: null };
    q.then = (r: (v: unknown) => unknown) => r(res(table));
    q.insert = async (rows: { agent_id: string; fire_key: string } | Array<{ agent_id: string; fire_key: string }>) => {
      if (st.claimError) return { error: { code: st.claimError, message: "claim down" } };
      // One insert of several rows is all or nothing, as Postgres does it (cross-exam round 79).
      const ks = (Array.isArray(rows) ? rows : [rows]).map((row) => `${row.agent_id}|${row.fire_key}`);
      if (st.failKey && ks.includes(st.failKey)) return { error: { code: "57014", message: "statement timeout" } };
      if (ks.some((k) => st.claims.has(k))) return { error: { code: "23505", message: "dup" } };
      for (const k of ks) st.claims.set(k, st.now);
      return { error: null };
    };
    return q;
  },
} as never;
const agent = { id: "a1", company_id: "co1", owner_id: "m1", name: "a1", trigger: { kind: "deal_at_risk" }, actions: [{ kind: "notify", to: "rep" }], needs_approval: false };
// At risk: no next call and a close date already passed.
const atRisk = { id: "d1", repId: "r1", name: "d1", status: "open", amount: 100, nextCallDate: null, closeDate: "2026-11-20", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null };
const save = (at: string) => {
  st.now = at;
  return runAtRiskAgentsNow(admin, { companyId: "co1", prospectId: "d1" }, new Date(at));
};

beforeEach(() => {
  st.agents = [agent];
  st.deal = atRisk;
  st.snapshots = [];
  st.claims = new Map();
  st.now = "";
  st.fireKey = null;
  st.ran = [];
  st.q = { lte: null, gte: null, asc: false };
  st.tzFail = false;
  st.tz = "America/New_York";
  st.claimError = null;
  st.failKey = null;
  st.hook = null;
});

describe("a deal's at-risk agent acts at most once per company day", () => {
  it("a save keyed on yesterday and a save keyed on today, interleaved with the night's snapshot write: one acts", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    // Save A has read the snapshots (no 11-27 yet) and is about to claim; meanwhile the night writes 11-27 as watch
    // (from its earlier read) and save C runs to completion, keyed on 11-27.
    st.hook = async () => {
      st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T05:15:00Z" });
      expect(await save("2026-11-27T05:21:00Z")).toEqual({ acted: 1 });
    };
    expect(await save("2026-11-27T05:20:00Z")).toEqual({ acted: 0 });
    expect(st.ran.map((r) => r.fireKey)).toEqual([atRiskFireKey("d1", "2026-11-27")]);
  });
  it("the night acts on yesterday's key and fails before its snapshots; the retry stores watch; a later save the same day acts on nothing", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    const night = atRiskFires([agent as never], [atRisk as never], "2026-11-27", new Set(st.claims.keys()), newestLevelPerDeal(st.snapshots), undefined, "America/New_York");
    expect(night).toHaveLength(1);
    // The night claims as runRevenueDaily does (its day is the company's 11-27) and acts; then fails, no snapshots.
    st.now = "2026-11-27T05:16:00Z";
    expect(await claimAtRiskTurn(admin, "a1", night[0]!.fireKey, atRiskDayKey("d1", "2026-11-27"), "co1")).toBe(true);
    st.ran.push({ fireKey: night[0]!.fireKey });
    // A later slot retries after the deal recovered: it reads at 06:00 and stores 11-27 as watch.
    st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T06:00:00Z" });
    expect(await save("2026-11-27T18:00:00Z")).toEqual({ acted: 0 });
    expect(st.ran).toHaveLength(1);
  });
  it("a check that loses the turn's key takes no key for today either, so a later turn that day can still act (cross-exam round 79)", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    st.claims.set(`a1|${atRiskFireKey("d1", "2026-11-26")}`, "2026-11-27T08:00:00Z"); // another check already acted on this turn
    expect(await save("2026-11-27T09:00:00Z")).toEqual({ acted: 0 });
    expect(st.claims.has(`a1|${atRiskDayKey("d1", "2026-11-27")}`)).toBe(false);
    // The deal recovers, the night stores 11-27 as watch, and it turns at risk again: that turn acts.
    st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T10:00:00Z" });
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 1 });
    expect(st.ran.map((r) => r.fireKey)).toEqual([atRiskFireKey("d1", "2026-11-27")]);
  });
  it("a claim that fails after nothing was stored leaves the turn to a retry (cross-exam round 79)", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    // The turn's key fails to insert: nothing at all is stored, today's key included.
    st.failKey = `a1|${atRiskFireKey("d1", "2026-11-26")}`;
    expect(await save("2026-11-27T15:00:00Z")).toBeNull();
    expect(st.claims.size).toBe(0);
    st.failKey = null;
    expect(await save("2026-11-27T15:05:00Z")).toEqual({ acted: 1 });
  });
});

describe("a deal that recovers after its agent acted, then turns at risk on a later day, acts again (cross-exam round 80)", () => {
  // 11-27, 00:30 New York: the night hasn't written 11-27 yet; a save acts on the turn from 11-26, taking 11-27's day key.
  // The deal recovers and the night reads it at 01:00, after that: 11-27 is stored as watch, read after the day key.
  const actedThenRecovered = async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T05:30:00Z")).toEqual({ acted: 1 });
    st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T06:00:00Z" });
  };
  it("a save on 11-28 acts on the new turn", async () => {
    await actedThenRecovered();
    expect(await save("2026-11-28T15:00:00Z")).toEqual({ acted: 1 });
    expect(st.ran.map((r) => r.fireKey)).toEqual([atRiskFireKey("d1", "2026-11-26"), atRiskFireKey("d1", "2026-11-27")]);
  });
  it("so does the night of 11-28, once", async () => {
    await actedThenRecovered();
    const dayClaims = new Map([...st.claims].filter(([k]) => k.includes("|atriskday:")));
    const night = atRiskFires([agent as never], [atRisk as never], "2026-11-28", new Set(st.claims.keys()), newestLevelPerDeal(st.snapshots), undefined, "America/New_York", { dayClaims });
    expect(night.map((f) => f.fireKey)).toEqual([atRiskFireKey("d1", "2026-11-27")]);
    st.now = "2026-11-28T05:10:00Z";
    expect(await claimAtRiskTurn(admin, "a1", night[0]!.fireKey, atRiskDayKey("d1", "2026-11-28"), "co1")).toBe(true);
    // A save later that day: the turn and the day are both taken.
    expect(await save("2026-11-28T15:00:00Z")).toEqual({ acted: 0 });
  });
  it("the snapshot read before the save's day key missed the turn: nothing acts on 11-28", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T05:30:00Z")).toEqual({ acted: 1 });
    st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T05:15:00Z" });
    expect(await save("2026-11-28T15:00:00Z")).toEqual({ acted: 0 });
    expect(st.ran).toHaveLength(1);
  });
});

describe("claimAtRiskTurn in one statement (cross-exam round 80)", () => {
  it("the day key never has a turn key's shape, so the two rows of one insert never collide", () => {
    expect(atRiskDayKey("d1", "2026-11-27")).not.toBe(atRiskFireKey("d1", "2026-11-27"));
    expect(atRiskDayKey("d1", "2026-11-27")).toBe("atriskday:d1:2026-11-27");
  });
  it("both keys land together; a later check holding the same day key stores nothing", async () => {
    st.now = "2026-11-27T05:00:00Z";
    expect(await claimAtRiskTurn(admin, "a1", atRiskFireKey("d1", "2026-11-26"), atRiskDayKey("d1", "2026-11-27"), "co1")).toBe(true);
    expect(new Set(st.claims.values())).toEqual(new Set(["2026-11-27T05:00:00Z"]));
    expect(await claimAtRiskTurn(admin, "a1", atRiskFireKey("d1", "2026-11-25"), atRiskDayKey("d1", "2026-11-27"), "co1")).toBe(false);
    expect(st.claims.size).toBe(2);
  });
});
