import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "m", companyId: "co1" }))));
const adm = vi.hoisted(() => ({ inserted: [] as unknown[], tracker: { data: { id: "x" }, error: null } as { data: unknown; error: unknown } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "not", "eq"]) b[m] = () => b;
      b.maybeSingle = async () => adm.tracker;
      b.insert = async (row: unknown) => (adm.inserted.push(row), { error: null });
      return b;
    },
  }),
}));
type Res = { data: unknown; error: unknown };
const ID = "11111111-1111-4111-8111-111111111111";
const st = vi.hoisted(() => ({ reads: {} as Record<string, Res> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "not", "eq", "in", "is", "gte", "order", "limit"]) b[m] = () => b;
      // The calls' upper bound (review round 76: a switched-off tracker reads only the calls before it went off).
      let before: string | null = null;
      b.lt = (_c: string, v: string) => ((before = v), b);
      b.maybeSingle = async () => st.reads[t];
      b.range = async (from: number) => {
        if (from !== 0) return { data: [], error: null };
        const r = st.reads[t] as { data: Array<{ started_at?: string }> | null; error: unknown };
        return before && Array.isArray(r?.data) ? { ...r, data: r.data.filter((x) => !x.started_at || x.started_at < before!) } : r;
      };
      b.then = (r: (v: unknown) => unknown) => r(st.reads[t] ?? { data: [], error: null });
      return b;
    },
  }),
}));

import { GET, PUT } from "../route";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
const P = { params: Promise.resolve({ id: ID }) };
const req = (q = "") => ({ nextUrl: new URL(`http://x/api${q}`) }) as never;
const recent = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

beforeEach(() => {
  st.reads = {
    keyword_trackers: { data: { id: ID, name: "New bundle", created_at: recent(20) }, error: null },
    coaching_sessions: { data: [{ id: "s1", agent_id: "r1", started_at: recent(10) }, { id: "s2", agent_id: "r1", started_at: recent(5) }, { id: "s3", agent_id: "r2", started_at: recent(2) }], error: null },
    session_interaction_stats: { data: [{ session_id: "s1", transcript_version: 1 }, { session_id: "s2", transcript_version: 1 }], error: null }, // s3 not analysed yet
    tracker_hits: { data: [{ tracker_id: ID, session_id: "s1", transcript_version: 1, id: 1 }], error: null },
    profiles: { data: [{ id: "r1", full_name: "Rob" }], error: null },
    tracker_goals: { data: [{ id: 3, direction: "at_least", target_pct: 60 }], error: null },
  };
  adm.inserted = [];
  adm.tracker = { data: { id: ID }, error: null };
});

describe("GET tracker adoption", () => {
  it("share of analysed calls since the tracker started; unanalysed calls named, not counted", async () => {
    const j = await (await GET(req(), P)).json();
    expect(j).toMatchObject({ calls: 2, said: 1, rate: 0.5, awaitingAnalysis: 1, reps: [{ name: "Rob", calls: 2, said: 1 }] });
  });
  it("a tracker saved as a draft counts from when it went live (0562), so its draft days aren't 'didn't say it'", async () => {
    st.reads.keyword_trackers = { data: { id: ID, name: "New bundle", created_at: recent(20), live_at: recent(7) }, error: null };
    const j = await (await GET(req(), P)).json();
    expect(j).toMatchObject({ calls: 1, said: 0 }); // s1 (10 days ago) was before it went live
  });
  // Review round 75 (0621): a tracker switched off 7 days ago heard none of the calls after, so they aren't "didn't say it".
  it("a switched-off tracker counts only the calls before it went off", async () => {
    st.reads.keyword_trackers = { data: { id: ID, name: "New bundle", created_at: recent(20), active: false, deactivated_at: recent(7) }, error: null };
    const j = await (await GET(req(), P)).json();
    expect(j).toMatchObject({ calls: 1, said: 1, rate: 1 }); // s2 (5 days ago) came after it went off
  });
  it("a switched-off tracker doesn't count a later unanalysed call as awaiting analysis (review round 76)", async () => {
    st.reads.keyword_trackers = { data: { id: ID, name: "New bundle", created_at: recent(20), active: false, deactivated_at: recent(7) }, error: null };
    const j = await (await GET(req(), P)).json();
    expect(j).toMatchObject({ calls: 1, awaitingAnalysis: 0 }); // s3 (2 days ago, not analysed) came after it went off
  });
  it("a failed read is a 500, never a lower rate", async () => {
    st.reads.tracker_hits = { data: null, error: { message: "x" } };
    expect((await GET(req(), P)).status).toBe(500);
  });
  it("unknown tracker → 404", async () => {
    st.reads.keyword_trackers = { data: null, error: null };
    expect((await GET(req(), P)).status).toBe(404);
  });
});

describe("tracker goals", () => {
  it("GET shows the goal and whether it's met", async () => {
    expect(await (await GET(req(), P)).json()).toMatchObject({ goal: { direction: "at_least", targetPct: 60 }, goalStatus: "not_met", canSetGoal: true });
  });
  const put = (body: unknown) => new Request("http://x/api", { method: "PUT", body: JSON.stringify(body) }) as never;
  it("a manager sets and clears a goal (appended rows)", async () => {
    expect((await PUT(put({ direction: "at_most", targetPct: 5 }), P)).status).toBe(200);
    expect((await PUT(put({ clear: true }), P)).status).toBe(200);
    expect(adm.inserted).toEqual([
      { company_id: "co1", tracker_id: ID, direction: "at_most", target_pct: 5, set_by: "m" },
      { company_id: "co1", tracker_id: ID, direction: null, target_pct: null, set_by: "m" },
    ]);
  });
  it("refuses a bad goal, another company's tracker, and non-managers", async () => {
    expect((await PUT(put({ direction: "sideways", targetPct: 5 }), P)).status).toBe(400);
    expect((await PUT(put({ direction: "at_least", targetPct: 150 }), P)).status).toBe(400);
    adm.tracker = { data: null, error: null };
    expect((await PUT(put({ direction: "at_least", targetPct: 50 }), P)).status).toBe(404);
    vi.mocked(requireSalesCoachManager).mockResolvedValueOnce(null);
    expect((await PUT(put({ direction: "at_least", targetPct: 50 }), P)).status).toBe(403);
    expect(adm.inserted).toEqual([]);
  });
});

/** A tracker limited to deal stages (0420) counts only calls whose deal was at them when the call started (2026-12-08). */
describe("GET tracker adoption — staged tracker", () => {
  beforeEach(() => {
    st.reads.keyword_trackers = { data: { id: ID, name: "Pricing at demo", created_at: recent(20), stages: ["Demo"] }, error: null };
    st.reads.remote_prospect_calls = { data: [{ session_id: "s1", prospect_id: "p1" }, { session_id: "s2", prospect_id: "p2" }], error: null };
    st.reads.remote_prospect_events_now = { data: [{ id: 1, prospect_id: "p1", value: { label: "demo" }, created_at: recent(15) }, { id: 2, prospect_id: "p2", value: { label: "Proposal" }, created_at: recent(15) }], error: null };
  });
  it("the call at another stage is not in the share", async () => {
    const j = await (await GET(req(), P)).json();
    expect(j).toMatchObject({ calls: 1, said: 1, rate: 1 });
  });
  it("a failed stage read is a 500", async () => {
    st.reads.remote_prospect_events_now = { data: null, error: { message: "x" } };
    expect((await GET(req(), P)).status).toBe(500);
  });
});
