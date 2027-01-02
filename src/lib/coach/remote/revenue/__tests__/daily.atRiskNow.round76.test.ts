import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 76 (supervisor and cross-exam round 76): a check during the day (a save, an analyzed call) reads today's
 * snapshot too, so it and the next night derive the same fire key — one turn acts once; a deal today's snapshot holds as
 * at risk never acts on a save; a failed time-zone read acts on nothing. Plus the snapshot read's order, lookback bound,
 * the time zone reaching the risk rule, and a claim that fails for another reason.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  deal: null as unknown,
  snapshots: [] as Array<{ prospect_id: string; day: string; level: string; read_at?: string }>,
  // Each claim's database time (cross-exam round 80: a day key's time is read against the snapshot's read time).
  claims: new Map<string, string>(),
  now: "",
  fireKey: null as string[] | null,
  ran: [] as Array<{ fireKey: string }>,
  q: { lte: null as string | null, gte: null as string | null, asc: false },
  tzFail: false,
  tz: "America/New_York",
  claimError: null as string | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async () => [st.deal]) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, _agent: unknown, _pid: string, _t: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { acted: false };
    st.ran.push({ fireKey: on.fireKey });
    return { acted: true };
  }),
}));
import { atRiskDayKey, atRiskFireKey, atRiskFires, newestLevelPerDeal, runAtRiskAgentsNow } from "../daily";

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
// What the next night reads: every claim's key, and when each day key was taken.
const fired = () => new Set(st.claims.keys());
const dayClaims = () => new Map([...st.claims].filter(([k]) => k.includes("|atriskday:")));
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
});

describe("runAtRiskAgentsNow and the night run (review round 76)", () => {
  it("a save after that day's snapshot, then the next night: one turn acts once", async () => {
    // Night of 11-27 (05:15 UTC = 00:15 New York) stored the deal as watch; at 15:00 UTC a save turns it at risk.
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }, { prospect_id: "d1", day: "2026-11-27", level: "watch" }];
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 1 });
    expect(st.ran).toEqual([{ fireKey: atRiskFireKey("d1", "2026-11-27") }]);
    // The next night reads the snapshots before its own day and what has been claimed.
    const prior = newestLevelPerDeal(st.snapshots.filter((r) => r.day < "2026-11-28"));
    const night = atRiskFires([agent as never], [atRisk as never], "2026-11-28", fired(), prior, undefined, "America/New_York", { dayClaims: dayClaims() });
    expect(night).toEqual([]);
  });
  it("a save before that day's snapshot keys on yesterday's, as that night will", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T03:00:00Z")).toEqual({ acted: 1 }); // 22:00 on 11-26 in New York
    expect(st.ran).toHaveLength(1);
    const key = st.ran[0]!.fireKey;
    // The night of 11-27 reads 11-26's snapshot as its prior: the same key, refused.
    const night = atRiskFires([agent as never], [atRisk as never], "2026-11-27", fired(), newestLevelPerDeal(st.snapshots), undefined, "America/New_York");
    expect(night).toEqual([]);
    expect(key).toBe(atRiskFireKey("d1", "2026-11-26"));
  });
  it("a deal today's snapshot already holds as at risk doesn't act on a save (the night never would)", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }, { prospect_id: "d1", day: "2026-11-27", level: "at_risk" }];
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 0 });
    expect(st.ran).toEqual([]);
  });
  it("the night path still never counts a snapshot from its own day", () => {
    const prior = newestLevelPerDeal([{ prospect_id: "d1", day: "2026-11-27", level: "watch" }]);
    expect(atRiskFires([agent as never], [atRisk as never], "2026-11-27", new Set(), prior, undefined, "UTC")).toEqual([]);
    expect(atRiskFires([agent as never], [atRisk as never], "2026-11-27", new Set(), prior, undefined, "UTC", { today: true })).toHaveLength(1);
  });
  it("a failed time-zone read acts on nothing and answers null", async () => {
    st.tzFail = true;
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-25", level: "watch" }, { prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T02:00:00Z")).toBeNull();
    expect(st.ran).toEqual([]);
  });
  it("reads the newest snapshot, not the oldest in the window", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-21", level: "watch" }, { prospect_id: "d1", day: "2026-11-26", level: "at_risk" }];
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 0 });
  });
  it("a snapshot older than the lookback window doesn't count", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-01", level: "watch" }];
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 0 });
  });
  it("the company's time zone reaches the risk rule (a call's day is its local day)", async () => {
    // 02:00 UTC on 11-27 is 21:00 on 11-26 in New York. The next call was booked for 11-25; the last call was at 02:00 UTC
    // on 11-25, which is 11-24 in New York: the call was missed there (with the passed close date, two reasons), not in UTC.
    st.deal = { ...atRisk, nextCallDate: "2026-11-25", lastCallAt: "2026-11-25T02:00:00Z" };
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-25", level: "watch" }];
    expect(await save("2026-11-27T02:00:00Z")).toEqual({ acted: 1 });
  });
  it("a save while the night is mid-run acts once, though the night then stores the deal as not at risk (supervisor round 77)", async () => {
    // The night of 11-27 (New York) has read the deal as watch and is running its other agents; a save turns it at risk.
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T05:20:00Z")).toEqual({ acted: 1 });
    expect(st.ran).toEqual([{ fireKey: atRiskFireKey("d1", "2026-11-26") }]);
    // The night writes 11-27's snapshot from its earlier read (05:15, before the save's day key): watch.
    st.snapshots.push({ prospect_id: "d1", day: "2026-11-27", level: "watch", read_at: "2026-11-27T05:15:00Z" });
    // A later save that day keys on 11-27 and acts on nothing; nor does the next night.
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 0 });
    const night = atRiskFires([agent as never], [atRisk as never], "2026-11-28", fired(), newestLevelPerDeal(st.snapshots), undefined, "America/New_York", { dayClaims: dayClaims() });
    expect(night).toEqual([]);
    expect(st.ran).toHaveLength(1);
  });
  it("a save on a turn keyed on today takes the day key beside it, in one insert (cross-exam round 80)", async () => {
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-27", level: "watch" }];
    expect(await save("2026-11-27T15:00:00Z")).toEqual({ acted: 1 });
    expect([...st.claims.keys()]).toEqual([`a1|${atRiskDayKey("d1", "2026-11-27")}`, `a1|${atRiskFireKey("d1", "2026-11-27")}`]);
  });
  it("a claim that fails for another reason acts on nothing and answers null", async () => {
    st.claimError = "XX000";
    st.snapshots = [{ prospect_id: "d1", day: "2026-11-26", level: "watch" }];
    expect(await save("2026-11-27T15:00:00Z")).toBeNull();
    expect(st.ran).toEqual([]);
  });
});
