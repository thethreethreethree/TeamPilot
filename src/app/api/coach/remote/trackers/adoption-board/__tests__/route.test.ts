import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
type Res = { data: unknown; error: unknown };
const st = vi.hoisted(() => ({ reads: {} as Record<string, Res>, iss: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    // rss_deal_signals (0375): when each closed deal closed (Phase 17 review).
    rpc: async () => st.reads.rss_deal_signals ?? { data: [], error: null },
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "not", "eq", "in", "gte", "order", "limit"]) b[m] = () => b;
      b.is = (c: string, v: unknown) => (st.iss.push([t, c, v]), b);
      b.range = async (from: number) => (from === 0 ? st.reads[t] : { data: [], error: null });
      b.then = (r: (v: unknown) => unknown) => r(st.reads[t] ?? { data: [], error: null });
      return b;
    },
  }),
}));

// ?by=team (F18.4): the org chart and the tree check.
const org = vi.hoisted(() => ({ manager: true, visible: null as string[] | null, people: [] as Array<{ id: string; managerId: string | null }> }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (org.manager ? { userId: "m", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => (org.visible === null ? ids : org.visible.filter((i) => ids.includes(i)))) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/coach/remote/teamScope", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/teamScope")>()),
  companyPeople: vi.fn(async () => org.people.map((p) => ({ ...p, companyId: "co1", isCompanyAdmin: false, isSalesCoachManager: false }))),
}));

import { GET } from "../route";
const req = (q = "") => ({ nextUrl: new URL(`http://x/api${q}`) }) as never;
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

beforeEach(() => {
  st.iss = [];
  st.reads = {
    keyword_trackers_live: { data: [{ id: "t-old", name: "Bundle", created_at: ago(60) }, { id: "t-new", name: "Decision date", created_at: ago(3) }], error: null },
    coaching_sessions: { data: [{ id: "s1", agent_id: "r", started_at: ago(10) }, { id: "s2", agent_id: "r", started_at: ago(1) }], error: null },
    session_interaction_stats: { data: [{ session_id: "s1", transcript_version: 1 }, { session_id: "s2", transcript_version: 1 }], error: null },
    tracker_hits: { data: [{ tracker_id: "t-old", session_id: "s1", transcript_version: 1, id: 1 }, { tracker_id: "t-new", session_id: "s2", transcript_version: 1, id: 2 }], error: null },
    tracker_goals: { data: [{ id: 5, tracker_id: "t-old", direction: "at_least", target_pct: 40 }], error: null },
  };
});

describe("GET adoption board", () => {
  it("leaves erased calls out: they keep their stats but not their tracker hits (supervisor round 74)", async () => {
    await GET(req());
    expect(st.iss).toContainEqual(["coaching_sessions", "erased_at", null]);
  });
  it("each message counts calls since IT started listening, with its own goal", async () => {
    const j = await (await GET(req())).json();
    const by = Object.fromEntries(j.rows.map((r: { id: string }) => [r.id, r]));
    expect(by["t-old"]).toMatchObject({ calls: 2, said: 1, rate: 0.5, goal: { direction: "at_least", targetPct: 40 }, goalStatus: "met" });
    expect(by["t-new"]).toMatchObject({ calls: 1, said: 1, rate: 1, goal: null, goalStatus: null }); // s1 predates it
  });
  it("a tracker saved as a draft counts from when it went live (0562)", async () => {
    st.reads.keyword_trackers_live = { data: [{ id: "t-old", name: "Bundle", created_at: ago(60), live_at: ago(5) }], error: null };
    const j = await (await GET(req())).json();
    expect(j.rows[0]).toMatchObject({ calls: 1, said: 0 }); // s1 (10 days ago) predates going live
  });
  it("a failed read is a 500", async () => {
    st.reads.session_interaction_stats = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
  });
});

describe("GET adoption board ?by=team (F18.4, 2026-11-26)", () => {
  beforeEach(() => {
    org.manager = true;
    org.visible = null;
    // m1 leads r; m2 leads r2 (who has no calls here)
    org.people = [{ id: "m1", managerId: null }, { id: "r", managerId: "m1" }, { id: "m2", managerId: null }, { id: "r2", managerId: "m2" }];
    st.reads.profiles = { data: [{ id: "m1", full_name: "Max" }, { id: "m2", full_name: "Rae" }], error: null };
  });
  it("each message's share of calls per team the caller may see", async () => {
    const j = await (await GET(req("?by=team"))).json();
    expect(j.teams).toEqual([{ id: "m1", name: "Max's team" }, { id: "m2", name: "Rae's team" }]);
    const old = j.rows.find((r: { id: string }) => r.id === "t-old");
    expect(old.byTeam).toEqual([{ teamId: "m1", calls: 2, said: 1, rate: 0.5 }, { teamId: "m2", calls: 0, said: 0, rate: null }]);
  });
  it("only teams whose manager the tree allows; managers only", async () => {
    org.visible = ["m1"];
    const j = await (await GET(req("?by=team"))).json();
    expect(j.teams.map((t: { id: string }) => t.id)).toEqual(["m1"]);
    org.manager = false;
    expect((await GET(req("?by=team"))).status).toBe(403);
  });
});


describe("GET adoption board ?basis=deals (RSS Phase 17b/17c)", () => {
  it("each message's share of deals with a call, and the deals' outcomes, through the caller's reads", async () => {
    st.reads.remote_prospect_calls = { data: [{ session_id: "s1", prospect_id: "d1" }, { session_id: "s2", prospect_id: "d1" }], error: null };
    st.reads.remote_prospects_current = { data: [{ id: "d1", status: "won" }], error: null };
    const j = await (await GET(req("?basis=deals"))).json();
    const by = Object.fromEntries(j.rows.map((r: { id: string }) => [r.id, r]));
    // t-old: both calls are on d1 and s1 said it → one deal, said.
    expect(by["t-old"].byDeal).toMatchObject({ deals: 1, said: 1, rate: 1, outcomes: { saidClosed: 1, saidWon: 1, notClosed: 0, saidWinRate: null } });
  });
  it("returns each deal's name, amount, close date and stage, and which deals each message was said on (C-ENAB-32)", async () => {
    st.reads.remote_prospect_calls = { data: [{ session_id: "s1", prospect_id: "d1" }], error: null };
    st.reads.remote_prospects_current = { data: [{ id: "d1", status: "open", name: "Acme", amount: "1200", close_date: "2026-12-30", stage_label: "Demo" }], error: null };
    const j = await (await GET(req("?basis=deals"))).json();
    expect(j.deals).toEqual({ d1: { name: "Acme", amount: 1200, closeDate: "2026-12-30", stage: "Demo", status: "open" } });
    const by = Object.fromEntries(j.rows.map((r: { id: string }) => [r.id, r]));
    expect(by["t-old"].byDeal.saidIn).toEqual(["d1"]);
  });
  it("a failed deal read is a 500", async () => {
    st.reads.remote_prospect_calls = { data: null, error: { message: "x" } };
    expect((await GET(req("?basis=deals"))).status).toBe(500);
  });
  it("without ?basis=deals there is no byDeal", async () => {
    const j = await (await GET(req())).json();
    expect(j.rows[0].byDeal).toBeUndefined();
    expect(j.deals).toBeUndefined();
  });
});

/**
 * A tracker limited to deal stages (0420): its share is over the calls whose deal was at those stages when the call
 * started (stagesAtCalls, the scan's read) — other calls were never listened to (2026-12-08).
 */
describe("GET adoption board — staged trackers", () => {
  beforeEach(() => {
    st.reads.keyword_trackers_live = { data: [{ id: "t-old", name: "Bundle", created_at: ago(60) }, { id: "t-st", name: "Pricing at demo", created_at: ago(60), stages: ["Demo"] }], error: null };
    st.reads.tracker_hits = { data: [{ tracker_id: "t-old", session_id: "s1", transcript_version: 1, id: 1 }, { tracker_id: "t-st", session_id: "s1", transcript_version: 1, id: 2 }], error: null };
    st.reads.remote_prospect_calls = { data: [{ session_id: "s1", prospect_id: "p1" }, { session_id: "s2", prospect_id: "p2" }], error: null };
    st.reads.remote_prospect_events_now = { data: [{ id: 1, prospect_id: "p1", value: { label: "Demo" }, created_at: ago(30) }, { id: 2, prospect_id: "p2", value: { label: "Proposal" }, created_at: ago(30) }], error: null };
  });
  it("the staged tracker counts only the call at its stage; the other tracker still counts both", async () => {
    const j = await (await GET(req())).json();
    const by = Object.fromEntries(j.rows.map((r: { id: string }) => [r.id, r]));
    expect(by["t-st"]).toMatchObject({ calls: 1, said: 1, rate: 1 });
    expect(by["t-old"]).toMatchObject({ calls: 2, said: 1, rate: 0.5 });
  });
  it("a failed stage read is a 500, never every stage", async () => {
    st.reads.remote_prospect_calls = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
  });
  it("no staged tracker: the stages aren't read at all", async () => {
    st.reads.keyword_trackers_live = { data: [{ id: "t-old", name: "Bundle", created_at: ago(60) }], error: null };
    st.reads.remote_prospect_calls = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(200);
  });
});

describe("GET adoption board ?by=rep (C-ENAB-31)", () => {
  beforeEach(() => {
    org.manager = true;
    st.reads.coaching_sessions = { data: [{ id: "s1", agent_id: "r", started_at: ago(10) }, { id: "s2", agent_id: "r", started_at: ago(1) }, { id: "s3", agent_id: "q", started_at: ago(2) }], error: null };
    st.reads.session_interaction_stats = { data: [1, 2, 3].map((n) => ({ session_id: `s${n}`, transcript_version: 1 })), error: null };
    st.reads.profiles = { data: [{ id: "r", full_name: "Rae" }, { id: "q", full_name: "Quinn" }], error: null };
  });
  it("one column per person with calls, each over their own calls only", async () => {
    const j = await (await GET(req("?by=rep"))).json();
    expect(j.by).toBe("rep");
    expect(j.teams).toEqual([{ id: "q", name: "Quinn" }, { id: "r", name: "Rae" }]);
    const old = j.rows.find((r: { id: string }) => r.id === "t-old");
    expect(old.byTeam).toEqual([{ teamId: "q", calls: 1, said: 0, rate: 0 }, { teamId: "r", calls: 2, said: 1, rate: 0.5 }]);
  });
  it("every person with a call gets a column, past 200 (review 2026-12-20)", async () => {
    const n = 250;
    st.reads.coaching_sessions = { data: Array.from({ length: n }, (_, i) => ({ id: `x${i}`, agent_id: `p${i}`, started_at: ago(1) })), error: null };
    st.reads.session_interaction_stats = { data: Array.from({ length: n }, (_, i) => ({ session_id: `x${i}`, transcript_version: 1 })), error: null };
    st.reads.profiles = { data: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, full_name: `Rep ${i}` })), error: null };
    const j = await (await GET(req("?by=rep"))).json();
    expect(j.teams).toHaveLength(n);
  });
  it("managers only", async () => {
    org.manager = false;
    expect((await GET(req("?by=rep"))).status).toBe(403);
  });
});
