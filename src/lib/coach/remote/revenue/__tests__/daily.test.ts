import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The nightly revenue job (0382). Pinned: only open deals are recorded, with dealRisk's verdict; the company is passed
 * to the pinned reader; a company whose read fails is counted and nothing is written for it; a close-date agent fires
 * on deals inside its window, once per deal and close date.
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
import { closeDateFires, closeFireKey, companyToday, dayIn, nextCallFireKey, nextCallFires, quietFireKey, quietFires, runRevenueDaily, snapshotRows } from "../daily";

const DAY = "2026-11-27";
const FAIL = { agents: false };
const NOW = new Date("2026-11-27T12:00:00Z");
const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: "2026-12-01", closeDate: null, lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null, ...o });
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "range"]) q[m] = () => q;
    q.range = (f: number) => (table === "agents" && FAIL.agents) ? Promise.resolve({ data: null, error: { message: "agents down" } }) : Promise.resolve({ data: f > 0 ? [] : table === "companies" ? st.companies : table === "agents" ? st.agents : table === "agent_fires" ? st.claims : table === "deal_warning_snapshots" ? st.stored : table === "profiles" ? st.people : [], error: null });
    // the "already recorded today?" count
    q.maybeSingle = async () => ({ data: table === "deal_stage_lists" ? st.stageList : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "profiles" ? st.people : null, count: table === "deal_warning_snapshots" ? st.doneCount : 0, error: null });
    q.insert = async (rows: unknown) => {
      if (table === "agent_fires") {
        const k = `${(rows as { agent_id: string }).agent_id}|${(rows as { fire_key: string }).fire_key}`;
        if (st.claimSet.has(k)) return { error: { code: "23505", message: "dup" } };
        st.claimSet.add(k);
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

describe("snapshotRows", () => {
  it("records open deals only, with dealRisk's level and reasons", () => {
    const rows = snapshotRows("co1", DAY, [deal("a", { nextCallDate: null }), deal("b", { status: "won" })] as never);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ company_id: "co1", day: DAY, prospect_id: "a", rep_id: "r1" });
    expect(rows[0]!.reasons).toContain("no_next_call");
  });
});

describe("closeDateFires", () => {
  const agent = { id: "ag", company_id: "co1", owner_id: "m", name: "Close soon", trigger: { kind: "close_date_near" as const, days: 7 }, actions: [] };
  it("fires on open deals closing within the window, not before today or past it, not twice", () => {
    const deals = [deal("in", { closeDate: "2026-12-03" }), deal("edge", { closeDate: "2026-12-04" }), deal("late", { closeDate: "2026-12-05" }), deal("past", { closeDate: "2026-11-26" }), deal("won", { status: "won", closeDate: "2026-12-01" })] as never;
    expect(closeDateFires([agent], deals, DAY, new Set()).map((f) => f.prospectId)).toEqual(["in", "edge"]);
    const fired = new Set([`ag|${closeFireKey("in", "2026-12-03", 7)}`]);
    expect(closeDateFires([agent], deals, DAY, fired).map((f) => f.prospectId)).toEqual(["edge"]);
  });
  it("other triggers never fire here", () => {
    expect(closeDateFires([{ ...agent, trigger: { kind: "deal_stage", status: "won" } }] as never, [deal("in", { closeDate: "2026-12-03" })] as never, DAY, new Set())).toEqual([]);
  });
});

describe("quietFires (0389, E8)", () => {
  const agent = { id: "aq", company_id: "co1", owner_id: "m", name: "Gone quiet", trigger: { kind: "deal_gone_quiet" as const }, actions: [] };
  it("fires on open deals dealRisk calls gone quiet, once per quiet spell; a recent call or a closed deal doesn't", () => {
    const deals = [deal("quiet", { lastCallAt: "2026-10-01T00:00:00Z" }), deal("recent"), deal("won", { status: "won", lastCallAt: "2026-10-01T00:00:00Z" })] as never;
    expect(quietFires([agent], deals, DAY, new Set()).map((f) => f.fireKey)).toEqual([quietFireKey("quiet", "2026-10-01T00:00:00Z")]);
    expect(quietFires([agent], deals, DAY, new Set([`aq|${quietFireKey("quiet", "2026-10-01T00:00:00Z")}`]))).toEqual([]);
    // A call since then ends the spell; quiet again later is a new key.
    expect(quietFireKey("quiet", "2026-11-01T00:00:00Z")).not.toBe(quietFireKey("quiet", "2026-10-01T00:00:00Z"));
  });
  it("a recent reply (0439) keeps a deal from firing; an old one keys the spell from the reply, not the call", () => {
    const replied = [deal("quiet", { lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: `${DAY}T08:00:00Z` })] as never;
    expect(quietFires([agent], replied, DAY, new Set())).toEqual([]);
    const oldReply = [deal("quiet", { lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: "2026-10-05T00:00:00Z" })] as never;
    expect(quietFires([agent], oldReply, DAY, new Set()).map((f) => f.fireKey)).toEqual([quietFireKey("quiet", "2026-10-05T00:00:00Z")]);
    // No reply: the key is the call's, exactly as before 0439 — nothing already fired fires again.
    expect(quietFires([agent], [deal("quiet", { lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: null })] as never, DAY, new Set()).map((f) => f.fireKey)).toEqual([quietFireKey("quiet", "2026-10-01T00:00:00Z")]);
  });
  it("other triggers never fire here", () => {
    expect(quietFires([{ ...agent, trigger: { kind: "close_date_near", days: 7 } }] as never, [deal("quiet", { lastCallAt: "2026-10-01T00:00:00Z" })] as never, DAY, new Set())).toEqual([]);
  });
});

describe("nextCallFires (0390, E11)", () => {
  const agent = { id: "ap", company_id: "co1", owner_id: "m", name: "Meeting prep", trigger: { kind: "next_call_tomorrow" as const }, actions: [] };
  it("fires on open deals whose next call is tomorrow, or today (booked after last night's run), once per deal and date", () => {
    const deals = [deal("tmrw", { nextCallDate: "2026-11-28" }), deal("today", { nextCallDate: "2026-11-27" }), deal("later", { nextCallDate: "2026-11-29" }), deal("past", { nextCallDate: "2026-11-26" }), deal("won", { status: "won", nextCallDate: "2026-11-28" })] as never;
    expect(nextCallFires([agent], deals, DAY, new Set()).map((f) => f.fireKey)).toEqual([nextCallFireKey("tmrw", "2026-11-28"), nextCallFireKey("today", "2026-11-27")]);
    // the night before already fired it: the morning run doesn't again
    expect(nextCallFires([agent], [deal("tmrw", { nextCallDate: "2026-11-28" })] as never, "2026-11-28", new Set([`ap|${nextCallFireKey("tmrw", "2026-11-28")}`]))).toEqual([]);
    expect(nextCallFires([agent], deals, DAY, new Set([`ap|${nextCallFireKey("tmrw", "2026-11-28")}`])).map((f) => f.prospectId)).toEqual(["today"]);
    // moved to another day: a new key, so it runs again the night before
    expect(nextCallFireKey("tmrw", "2026-12-02")).not.toBe(nextCallFireKey("tmrw", "2026-11-28"));
  });
  it("other triggers never fire here", () => {
    expect(nextCallFires([{ ...agent, trigger: { kind: "deal_gone_quiet" } }] as never, [deal("tmrw", { nextCallDate: "2026-11-28" })] as never, DAY, new Set())).toEqual([]);
  });
});

describe("runRevenueDaily", () => {
  it("runs meeting-prep agents once per deal and date", async () => {
    st.deals = { co1: [deal("m", { nextCallDate: "2026-11-28" })] };
    st.agents = [{ id: "ap", company_id: "co1", owner_id: "m", name: "x", trigger: { kind: "next_call_tomorrow" }, actions: [] }];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(1);
    expect(st.ran).toEqual([{ agent: "ap", pid: "m", test: false, fireKey: nextCallFireKey("m", "2026-11-28") }]);
    st.ran = [];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(0);
  });
  it("runs gone-quiet agents once per spell, with the fire key", async () => {
    st.deals = { co1: [deal("q", { lastCallAt: "2026-10-01T00:00:00Z" })] };
    st.agents = [{ id: "aq", company_id: "co1", owner_id: "m", name: "x", trigger: { kind: "deal_gone_quiet" }, actions: [] }];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(1);
    expect(st.ran).toEqual([{ agent: "aq", pid: "q", test: false, fireKey: quietFireKey("q", "2026-10-01T00:00:00Z") }]);
    st.ran = [];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(0);
  });
  it("reads each company through the pinned reader; a failed company is counted and gets nothing written", async () => {
    st.deals = { co1: [deal("a")], co2: null };
    const r = await runRevenueDaily(admin, NOW);
    expect(st.asked).toEqual([{ companyId: "co1", sentiment: true }, { companyId: "co2", sentiment: true }]);
    expect(r).toMatchObject({ companies: 1, snapshots: 1, failedCompanies: 1 });
    expect(st.upserts.flat()).toEqual([expect.objectContaining({ company_id: "co1", prospect_id: "a" })]);
  });
  it("runs close-date agents once, with the fire key", async () => {
    st.deals = { co1: [deal("a", { closeDate: "2026-11-30" })] };
    st.agents = [{ id: "ag", company_id: "co1", owner_id: "m", name: "x", trigger: { kind: "close_date_near", days: 7 }, actions: [] }];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(1);
    expect(st.ran).toEqual([{ agent: "ag", pid: "a", test: false, fireKey: closeFireKey("a", "2026-11-30", 7) }]);
    // A second, overlapping run: the claim is taken, so it doesn't act.
    st.ran = [];
    expect((await runRevenueDaily(admin, NOW)).fired).toBe(0);
    expect(st.ran).toEqual([]);
  });
  it("a second run the same day writes only what isn't stored; a racing duplicate is 'already there'", async () => {
    st.deals = { co1: [deal("a"), deal("b"), deal("c")] };
    st.stored = [{ id: 1, prospect_id: "a" }];
    st.dupOnce = true;
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ failedCompanies: 0, snapshots: 2 });
    expect(st.upserts.flat().map((x) => (x as { prospect_id: string }).prospect_id)).toEqual(["b", "c"]);
  });
  it("a company already recorded for its day is skipped (a later slot continues an earlier run)", async () => {
    st.deals = { co1: [deal("a")] };
    st.doneCount = 3;
    const r = await runRevenueDaily(admin, NOW);
    expect(st.asked).toEqual([]);
    expect(r).toMatchObject({ companies: 0, snapshots: 0, failedCompanies: 0 });
  });
  it("out of time: the companies not started are counted as remaining", async () => {
    st.deals = { co1: [deal("a")], co2: [deal("b")] };
    const r = await runRevenueDaily(admin, NOW, -1);
    expect(r).toMatchObject({ remaining: 2, companies: 0 });
  });
  it("0485: an open deal past a stage that needs a contract, with none, tells its rep; one with a contract doesn't", async () => {
    st.deals = { co1: [deal("nc", { stageLabel: "Negotiation" }), deal("hc", { stageLabel: "Negotiation", contract: "drafted" }), deal("early", { stageLabel: "Discovery" })] };
    st.stageList = { stages: [{ id: "s1", name: "Discovery", kind: "open" }, { id: "s2", name: "Contract", kind: "open", needs_contract: true }, { id: "s3", name: "Negotiation", kind: "open" }] };
    st.people = [{ id: "r1", status: "active" }];
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ contracts: 1, failedCompanies: 0 });
    expect(st.upserts.flat()).toContainEqual({ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "contract_missing", payload: { deal_id: "nc", stage_id: "s3" } });
  });

  it("0481: a deal the last snapshot saw gone quiet, answered since, tells its rep it is back", async () => {
    st.deals = { co1: [deal("bk", { lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: `${DAY}T08:00:00Z` })] };
    st.stored = [{ id: 1, prospect_id: "bk", day: "2026-11-26", reasons: ["gone_quiet"] }];
    st.people = [{ id: "r1", status: "active" }];
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ back: 1, failedCompanies: 0 });
    expect(st.upserts.flat()).toContainEqual({ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "deal_back", payload: { deal_id: "bk", back_at: `${DAY}T08:00:00Z` } });
  });

  it("0479: a renewal closing within 30 days tells its rep in the bell; the warnings still run", async () => {
    st.deals = { co1: [deal("rn", { dealType: "renewal", closeDate: "2026-12-20" }), deal("nb", { dealType: "new_business", closeDate: "2026-12-20" })] };
    st.people = [{ id: "r1", status: "active" }];
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ renewals: 1, snapshots: 2, failedCompanies: 0 });
    expect(st.upserts.flat()).toContainEqual({ company_id: "co1", recipient_id: "r1", agent_id: "r1", type: "renewal_due", payload: { deal_id: "rn", close_date: "2026-12-20" } });
  });
  it("the date agents failing writes no snapshots, so a later slot retries the company (review 2026-12-14)", async () => {
    st.companies = [{ id: "co1", timezone: "UTC" }];
    st.deals = { co1: [deal("a")] };
    FAIL.agents = true;
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ failedCompanies: 1, snapshots: 0 });
    expect(st.upserts.flat().filter((x) => (x as { prospect_id?: string }).prospect_id === "a" && "level" in (x as object))).toEqual([]);
    FAIL.agents = false;
    expect(await runRevenueDaily(admin, NOW)).toMatchObject({ failedCompanies: 0, snapshots: 1 });
  });
  it("one company throwing is counted; the next still runs", async () => {
    st.companies = [{ id: "co1", timezone: "UTC" }, { id: "co2", timezone: "UTC" }];
    st.deals = { co1: [deal("a")], co2: [deal("b")] };
    const { listProspects } = await import("../../prospects");
    vi.mocked(listProspects).mockImplementationOnce(async () => { throw new Error("network"); });
    const r = await runRevenueDaily(admin, NOW);
    expect(r).toMatchObject({ failedCompanies: 1, companies: 1 });
  });
});

describe("dayIn", () => {
  it("dates by the company's own timezone; invalid or unset is UTC", () => {
    const t = new Date("2026-11-28T05:15:00Z");
    expect(dayIn("America/Los_Angeles", t)).toBe("2026-11-27");
    expect(dayIn("Asia/Tokyo", t)).toBe("2026-11-28");
    expect(dayIn(null, t)).toBe("2026-11-28");
    expect(dayIn("Not/AZone", t)).toBe("2026-11-28");
  });
});

describe("companyToday — deal routes date by the company's day, not UTC (review 2026-12-14)", () => {
  const dbWith = (res: { data: unknown; error: unknown }) =>
    ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => res }) }) }) }) as never;
  // 02:00 UTC on Dec 15 is still the evening of Dec 14 in New York.
  const now = new Date("2026-12-15T02:00:00Z");

  it("a New York company's day is still the 14th", async () => {
    expect(await companyToday(dbWith({ data: { timezone: "America/New_York" }, error: null }), "co1", now)).toBe("2026-12-14");
  });
  it("no timezone set: the UTC day", async () => {
    expect(await companyToday(dbWith({ data: { timezone: null }, error: null }), "co1", now)).toBe("2026-12-15");
  });
  it("a failed read is logged and falls back to the UTC day", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await companyToday(dbWith({ data: null, error: { message: "boom" } }), "co1", now)).toBe("2026-12-15");
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
