import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/coverage (F10.11): managers only; every read on the manager's own client (so the tree and
 *  hidden calls apply), company-pinned; shares out of the period's finished phone/video calls; a failed read is a 500. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "mgr", companyId: "co1" }))));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
// Tracker dates are the company's calendar days (2026-12-06): the zone comes from the company's schedule settings.
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1, scheduleName: null })) }));
const st = vi.hoisted(() => ({
  eqs: [] as Array<[string, string, unknown]>,
  ins: [] as Array<[string, string, unknown]>,
  iss: [] as Array<[string, string, unknown]>,
  ors: [] as Array<[string, string]>,
  fail: null as string | null,
  rows: {} as Record<string, unknown[]>,
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "not", "neq", "gte", "order"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([t, c, v]), q);
      q.in = (c: string, v: unknown) => (st.ins.push([t, c, v]), q);
      q.is = (c: string, v: unknown) => (st.iss.push([t, c, v]), q);
      q.or = (f: string) => (st.ors.push([t, f]), q);
      const result = () => (st.fail === t ? { data: null, error: { message: "boom" } } : { data: st.rows[t] ?? [], error: null });
      q.range = async (from: number) => (from > 0 ? { data: [], error: null } : result());
      q.then = (res: (v: unknown) => unknown) => res(result());
      return q;
    },
  }),
}));
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { GET } from "../route";

const get = (days = "30") => GET(new Request(`http://x/api/coach/remote/coverage?days=${days}`) as never);
beforeEach(() => {
  st.eqs = [];
  st.ins = [];
  st.iss = [];
  st.ors = [];
  st.fail = null;
  st.rows = {
    coaching_sessions: ["c1", "c2", "c3", "c4"].map((id) => ({ id })),
    keyword_trackers: [{ id: "t1", name: "Pricing", active: true }],
    tracker_hits: [{ tracker_id: "t1", session_id: "c1" }, { tracker_id: "t1", session_id: "c2" }],
    events: [
      { subject: "sales_session:c1", payload: { intel: { topics: ["Budget"] } }, created_at: "2026-11-20T10:00:00Z" },
      { subject: "sales_session:c1", payload: { intel: { topics: ["Stale"] } }, created_at: "2026-11-24T10:00:00Z" },
    ],
  };
});

describe("GET coverage (F10.11)", () => {
  it("leaves erased calls out: they keep their stats but not their tracker hits (supervisor round 74)", async () => {
    expect((await get()).status).toBe(200);
    expect(st.iss).toContainEqual(["coaching_sessions", "erased_at", null]);
  });
  it("reads only trackers that could have heard a call in the period (review round 76)", async () => {
    const body = await (await get()).json();
    expect(st.ors).toEqual([["keyword_trackers", `active.eq.true,deactivated_at.is.null,deactivated_at.gt."${body.since}"`]]);
  });
  it("a non-manager is refused", async () => {
    vi.mocked(requireSalesCoachManager).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(403);
  });
  it("only 7, 30 or 90 days", async () => {
    expect((await get("12")).status).toBe(400);
  });
  it("shares out of the period's calls, the latest topic read per call, company-pinned reads", async () => {
    const body = await (await get()).json();
    expect(body).toMatchObject({ days: 30, calls: 4, enough: true });
    expect(body.trackers).toEqual([{ id: "t1", name: "Pricing", active: true, calls: 2, of: 4, enough: true, share: 0.5 }]);
    // Events arrive per chunk; the route sorts newest first, so c1's 24 Nov read ("Stale") is the latest one.
    expect(body.topics).toEqual([{ topic: "Stale", calls: 1, share: 0.25, timed: 0, avgMs: null }]);
    for (const t of ["coaching_sessions", "keyword_trackers", "tracker_hits"]) expect(st.eqs).toContainEqual([t, "company_id", "co1"]);
    expect(st.ins).toContainEqual(["coaching_sessions", "context", ["phone", "video"]]);
  });
  it("a hit on an older transcript version does not count once the call was corrected (2026-12-15)", async () => {
    st.rows.tracker_hits = [
      { tracker_id: "t1", session_id: "c1", transcript_version: 1 }, // c1 corrected to version 2, the words gone
      { tracker_id: "t1", session_id: "c2", transcript_version: 2 },
      { tracker_id: "t1", session_id: "c3", transcript_version: 1 }, // c3 has stats only for version 1: still current
    ];
    st.rows.session_interaction_stats = [
      { session_id: "c1", transcript_version: 1 },
      { session_id: "c1", transcript_version: 2 },
      { session_id: "c2", transcript_version: 2 },
      { session_id: "c3", transcript_version: 1 },
    ];
    const body = await (await get()).json();
    expect(body.trackers[0]).toMatchObject({ calls: 2, of: 4 });
  });
  it("a failed read of any part is a 500, never a smaller share", async () => {
    for (const t of ["coaching_sessions", "keyword_trackers", "tracker_hits", "session_interaction_stats", "events"]) {
      st.fail = t;
      expect((await get()).status, t).toBe(500);
    }
  });
});

/** A staged tracker (0420; 2026-12-08): its share is over calls whose deal was at its stages; a failed stage read is a 500. */
describe("GET coverage — staged tracker", () => {
  beforeEach(() => {
    st.rows.coaching_sessions = ["c1", "c2", "c3", "c4", "c5"].map((id) => ({ id, started_at: "2026-11-20T10:00:00Z", context: "phone" }));
    st.rows.keyword_trackers = [{ id: "t1", name: "Pricing at demo", active: true, stages: ["Demo"] }];
    st.rows.remote_prospect_calls = [{ session_id: "c1", prospect_id: "p1" }, { session_id: "c2", prospect_id: "p1" }, { session_id: "c3", prospect_id: "p2" }];
    st.rows.remote_prospect_events_now = [{ id: 1, prospect_id: "p1", value: { label: "Demo" }, created_at: "2026-11-01T00:00:00Z" }, { id: 2, prospect_id: "p2", value: { label: "Proposal" }, created_at: "2026-11-01T00:00:00Z" }];
  });
  it("the share is out of the calls at its stages only", async () => {
    const j = await (await get()).json();
    expect(j.trackers[0]).toMatchObject({ id: "t1", calls: 2, of: 2 });
  });
  it("a failed stage read is a 500", async () => {
    st.fail = "remote_prospect_calls";
    expect((await get()).status).toBe(500);
  });
  it("no staged tracker: no stage read", async () => {
    st.rows.keyword_trackers = [{ id: "t1", name: "Pricing", active: true }];
    st.fail = "remote_prospect_calls";
    expect((await get()).status).toBe(200);
  });
});

describe("GET coverage — one rep and the top performers' minutes (C-CI-66)", () => {
  const ev = (id: string, ms: number) => ({ subject: `sales_session:${id}`, payload: { intel: { topics: ["Pricing"], topicTime: [{ topic: "Pricing", ms }] } }, created_at: "2026-12-01T10:00:00Z" });
  const people = ["r1", "r2", "r3", "r4", "r5"];
  beforeEach(() => {
    st.rows.coaching_sessions = people.map((r, i) => ({ id: `c${i + 1}`, agent_id: r, started_at: "2026-12-01T10:00:00Z", context: "phone" }));
    st.rows.events = people.map((_, i) => ev(`c${i + 1}`, (i + 1) * 60_000)); // r1 1 min … r5 5 min
    st.rows.profiles = people.map((r) => ({ id: r, full_name: r.toUpperCase() }));
    // Scores: r5 and r4 best (top quarter of 5 = 2 people), 3 scored calls each.
    st.rows.pitch_scores_by_channel = people.flatMap((r, i) => [0, 1, 2].map(() => ({ rep_id: r, total: 50 + i * 10 })));
  });
  it("the team's minutes, with the top performers' over their own calls, and who can be picked", async () => {
    const body = await (await get()).json();
    expect(body.topics[0]).toMatchObject({ topic: "Pricing", calls: 5, avgMs: 180_000 });
    expect(body.top).toEqual({ reps: 2, topics: [{ topic: "Pricing", timed: 2, avgMs: 270_000 }] });
    expect(body.reps.map((r: { id: string }) => r.id)).toEqual(people);
  });
  it("?rep= narrows the shares to that person; the top performers stay the team's", async () => {
    const body = await (await GET(new Request("http://x/api/coach/remote/coverage?days=30&rep=00000000-0000-4000-8000-000000000000") as never)).json();
    expect(body.calls).toBe(0); // nobody with that id has calls in scope
    expect(body.top.reps).toBe(2);
    expect((await GET(new Request("http://x/api/coach/remote/coverage?days=30&rep=r1") as never)).status).toBe(400);
  });
  it("too few scored people: no top performers, never a guess", async () => {
    st.rows.pitch_scores_by_channel = [];
    expect((await (await get()).json()).top).toBeNull();
  });
});

// C-CI-75: talk more / less, from the outcome the rep marked on each call.
describe("GET coverage — what goes with a sale", () => {
  const sold = Array.from({ length: 6 }, (_, i) => `s${i}`);
  const lost = Array.from({ length: 6 }, (_, i) => `l${i}`);
  beforeEach(() => {
    st.rows.coaching_sessions = [...sold, ...lost].map((id) => ({ id, agent_id: "r1", started_at: "2026-12-01T10:00:00Z", context: "phone" }));
    st.rows.keyword_trackers = [{ id: "t1", name: "Benefits", active: true }];
    // Benefits came up on 5 of 6 sold calls and 1 of 6 no-sale calls.
    st.rows.tracker_hits = [...sold.slice(0, 5), lost[0]].map((session_id) => ({ tracker_id: "t1", session_id }));
    st.rows.events = [];
    st.rows.pitch_scores_by_channel = [
      ...sold.map((session_id) => ({ rep_id: "r1", total: 60, session_id, outcome: "sold" })),
      ...lost.map((session_id) => ({ rep_id: "r1", total: 40, session_id, outcome: "no_sale" })),
    ];
  });
  it("recommends talking more about a tracker that comes up on calls that sell", async () => {
    const body = await (await get()).json();
    expect(body.recommendations).toEqual([{ trackerId: "t1", name: "Benefits", direction: "more", soldWith: 5 / 6, soldWithout: 1 / 6, withCalls: 6, withoutCalls: 6 }]);
  });
  it("a follow-up isn't a decided outcome, so too few calls are left to say anything", async () => {
    st.rows.pitch_scores_by_channel = st.rows.pitch_scores_by_channel!.map((x, i) => (i % 2 ? { ...(x as object), outcome: "follow_up" } : x));
    expect((await (await get()).json()).recommendations).toEqual([]);
  });
});

describe("GET coverage: calls a smart tracker never read (supervisor round 81)", () => {
  beforeEach(() => {
    st.rows.keyword_trackers = [{ id: "t1", name: "Pricing", active: true }, { id: "s1", name: "Budget talk", kind: "smart", active: true }];
    st.rows.tracker_hits = [{ tracker_id: "t1", session_id: "c1" }, { tracker_id: "s1", session_id: "c1" }];
  });
  it("leaves a call out of a smart tracker's share when its read failed, for that tracker only", async () => {
    // c2: the whole read failed; c3: read, but not for s1 (a later group); keyword tracker t1 keeps every call.
    st.rows.smart_tracker_scans = [{ id: 1, session_id: "c2", ok: false, unread_tracker_ids: null }, { id: 2, session_id: "c3", ok: false, unread_tracker_ids: ["s1"] }];
    const body = await (await get()).json();
    expect(body.trackers.find((x: { id: string }) => x.id === "s1")).toMatchObject({ calls: 1, of: 2, share: 0.5 });
    expect(body.trackers.find((x: { id: string }) => x.id === "t1")).toMatchObject({ calls: 1, of: 4 });
    expect(st.ins).toContainEqual(["smart_tracker_scans", "session_id", ["c1", "c2", "c3", "c4"]]);
  });
  it("a failed read of the smart scans is a 500, never calls counted without it", async () => {
    st.fail = "smart_tracker_scans";
    expect((await get()).status).toBe(500);
  });
  it("with no smart tracker, the scans are not read", async () => {
    st.rows.keyword_trackers = [{ id: "t1", name: "Pricing", active: true }];
    expect((await get()).status).toBe(200);
    expect(st.ins.some(([t]) => t === "smart_tracker_scans")).toBe(false);
  });
});
