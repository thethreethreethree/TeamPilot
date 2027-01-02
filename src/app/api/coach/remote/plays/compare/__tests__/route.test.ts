import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/plays/compare (gap C-DASH-23, 2027-01-02): started plays side by side, each counted as its own
 * report counts it; an upcoming play is left out; a failed read is a 500, never a lower rate.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const mgr = vi.hoisted(() => ({ is: true }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => (mgr.is ? { userId: "mgr1", companyId: "co1" } : null)) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })), todayInTz: () => "2027-01-10" }));
const ad = vi.hoisted(() => ({ inputs: null as unknown }));
vi.mock("@/lib/coach/remote/adoptionRead", () => ({ readAdoptionInputs: vi.fn(async () => ad.inputs) }));

const PID = "6b000000-0000-4000-8000-000000000001";
const T1 = "6a000000-0000-4000-8000-000000000001";
const T2 = "6a000000-0000-4000-8000-000000000002";
const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  errors: {} as Record<string, { message: string }>,
  rpc: [] as unknown[],
}));
function chain(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "range", "limit"]) q[m] = () => q;
  const result = () => ({ data: db.errors[table] ? null : db.tables[table] ?? [], error: db.errors[table] ?? null });
  q.maybeSingle = async () => {
    const r = result();
    return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error };
  };
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return q;
}
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: (t: string) => chain(t), rpc: async () => ({ data: db.rpc, error: null }) }),
}));

import { GET } from "../route";
import { readAdoptionInputs } from "@/lib/coach/remote/adoptionRead";
import { GET as REPORT } from "../../[pid]/report/route";

const PID2 = "6b000000-0000-4000-8000-000000000002";
const PID3 = "6b000000-0000-4000-8000-000000000003";
const req = () => new Request("http://t/api/coach/remote/plays/compare") as never;
const call = (sessionId: string, repId: string) => ({ sessionId, repId, startedAt: "2027-01-05T10:00:00Z", version: 1 });
const playRow = (id: string, name: string, trackerIds: string[], startsOn = "2027-01-01") => ({ id, name, why: null, tracker_ids: trackerIds, rep_ids: null, starts_on: startsOn, ends_on: null, created_at: "2027-01-01T00:00:00Z" });

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  mgr.is = true;
  db.errors = {};
  db.rpc = [];
  db.tables = {
    // Newest first, as the route orders them. PID3 starts in 2099: not compared.
    sales_plays: [playRow(PID3, "Later", [T1], "2099-01-01"), playRow(PID2, "Budget only", [T1]), playRow(PID, "Budget first", [T1, T2])],
    sales_play_stops: [{ play_id: PID2, stopped_at: "2027-01-06T00:00:00Z" }],
    keyword_trackers: [
      { id: T1, name: "Ask for the budget", created_at: "2026-12-01T00:00:00Z", live_at: null, starts_on: null, ends_on: null, channels: null, stages: null, kind: "keyword", active: true, draft: false },
      { id: T2, name: "Name the next step", created_at: "2026-12-01T00:00:00Z", live_at: null, starts_on: null, ends_on: null, channels: null, stages: null, kind: "keyword", active: true, draft: false },
    ],
    remote_prospect_calls: [],
    remote_prospects_current: [],
    profiles: [{ id: "rep1", full_name: "Ana Rep" }, { id: "rep2", full_name: "Ben Rep" }],
  };
  ad.inputs = {
    sessionsInWindow: 2,
    calls: [call("s1", "rep1"), call("s2", "rep2")],
    hitsByTracker: new Map([[T1, [{ sessionId: "s1", version: 1 }, { sessionId: "s2", version: 1 }]], [T2, [{ sessionId: "s1", version: 1 }]]]),
    smartUnread: new Set(),
  };
});

describe("compare plays", () => {
  it("signed out is a 401", async () => {
    auth.ctx = null;
    expect((await GET(req())).status).toBe(401);
  });
  it("each started play is counted as its own report counts it; an upcoming play is left out", async () => {
    const r = await GET(req());
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.more).toBe(false);
    expect(j.plays.map((p: { id: string }) => p.id)).toEqual([PID2, PID]);
    expect(j.plays[0]).toMatchObject({ name: "Budget only", status: "ended", stoppedAt: "2027-01-06T00:00:00Z", calls: 2, ran: 2, rate: 1, switchedOff: 0 });
    expect(j.plays[1]).toMatchObject({ name: "Budget first", calls: 2, ran: 1, rate: 0.5 });
    // The same play's own report gives the same counts (one reader, one rule). The mock's single read takes the first row.
    db.tables.sales_plays = [playRow(PID, "Budget first", [T1, T2])];
    const own = await (await REPORT(new Request("http://t/x") as never, { params: Promise.resolve({ pid: PID }) })).json();
    expect({ calls: own.calls, ran: own.ran, rate: own.rate }).toEqual({ calls: j.plays[1].calls, ran: j.plays[1].ran, rate: j.plays[1].rate });
  });
  it("a switched-off message is counted on the row", async () => {
    (db.tables.keyword_trackers?.[1] as { active: boolean }).active = false;
    const j = await (await GET(req())).json();
    expect(j.plays[1]).toMatchObject({ id: PID, switchedOff: 1, calls: 2, ran: 1 });
    expect(j.plays[0]).toMatchObject({ id: PID2, switchedOff: 0 });
  });
  it("says how many were switched off before the time was kept (review round 76)", async () => {
    const t = db.tables.keyword_trackers?.[1] as { active: boolean; deactivated_at?: string | null };
    t.active = false;
    t.deactivated_at = null;
    expect((await (await GET(req())).json()).plays[1]).toMatchObject({ id: PID, switchedOff: 1, switchedOffUntimed: 1 });
    t.deactivated_at = "2027-01-06T00:00:00Z";
    expect((await (await GET(req())).json()).plays[1]).toMatchObject({ id: PID, switchedOff: 1, switchedOffUntimed: 0 });
  });
  it("no started play answers an empty comparison without reading calls", async () => {
    db.tables.sales_plays = [playRow(PID3, "Later", [T1], "2099-01-01")];
    ad.inputs = null;
    const j = await (await GET(req())).json();
    expect(j).toEqual({ plays: [], more: false });
  });
  it("past the limit, the latest 20 started plays are compared and the rest said", async () => {
    db.tables.sales_plays = Array.from({ length: 22 }, (_, i) => playRow(`6b000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`, `Play ${i}`, [T1]));
    const j = await (await GET(req())).json();
    expect(j.plays).toHaveLength(20);
    expect(j.plays[0].name).toBe("Play 0");
    expect(j.more).toBe(true);
  });
  it.each(["sales_plays", "sales_play_stops", "keyword_trackers", "remote_prospect_calls"])("a failed read of %s is a 500, never a lower rate", async (t) => {
    db.errors[t] = { message: "boom" };
    const r = await GET(req());
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "Couldn't compare the plays." });
  });
  it("the calls read failing is a 500", async () => {
    ad.inputs = null;
    expect((await GET(req())).status).toBe(500);
  });
});

// Review round 75.
describe("compare plays, round 75", () => {
  const OLD = "6b000000-0000-4000-8000-000000000009";
  const oldRow = { ...playRow(OLD, "Last year", [T1], "2026-01-05"), ends_on: "2026-01-09", created_at: "2026-01-01T00:00:00Z" };
  it("an old play that ended is read over its own days, not from its start to now; each read ends where its plays end", async () => {
    db.tables.sales_plays = [playRow(PID, "Budget first", [T1, T2]), oldRow];
    db.tables.keyword_trackers = (db.tables.keyword_trackers as Array<Record<string, unknown>>).map((t) => ({ ...t, created_at: "2025-12-01T00:00:00Z" }));
    vi.mocked(readAdoptionInputs).mockClear();
    const res = await GET(req());
    expect(res.status).toBe(200);
    const calls = vi.mocked(readAdoptionInputs).mock.calls;
    expect(calls).toHaveLength(2);
    const spans = calls.map((c) => [c[2], (c[4] as { until?: string }).until]).sort();
    expect(spans[0]).toEqual(["2026-01-01T00:00:00.000Z", "2026-01-11T00:00:00.000Z"]);
    expect(spans[1]![0]).toBe("2027-01-01T00:00:00.000Z");
  });
  it("when one play's calls can't be read, its row says so and the others still answer", async () => {
    db.tables.sales_plays = [playRow(PID, "Budget first", [T1, T2]), oldRow];
    db.tables.keyword_trackers = (db.tables.keyword_trackers as Array<Record<string, unknown>>).map((t) => ({ ...t, created_at: "2025-12-01T00:00:00Z" }));
    vi.mocked(readAdoptionInputs).mockImplementation(async (_db, _ids, since) => (String(since).startsWith("2026-01") ? null : (ad.inputs as never)));
    const body = (await (await GET(req())).json()) as { plays: Array<{ id: string; unread?: boolean; calls?: number }> };
    vi.mocked(readAdoptionInputs).mockImplementation(async () => ad.inputs as never);
    expect(body.plays.find((p) => p.id === OLD)).toMatchObject({ unread: true });
    expect(body.plays.find((p) => p.id === PID)).toMatchObject({ calls: 2 });
  });
  it("every play's calls failing is a 500", async () => {
    vi.mocked(readAdoptionInputs).mockImplementation(async () => null);
    const res = await GET(req());
    vi.mocked(readAdoptionInputs).mockImplementation(async () => ad.inputs as never);
    expect(res.status).toBe(500);
  });
  it("a rep is shown the plays for them, not one aimed at other reps; a manager sees every play", async () => {
    db.tables.sales_plays = [{ ...playRow(PID2, "For Ben", [T1]), rep_ids: ["rep2"] }, playRow(PID, "Budget first", [T1, T2])];
    db.tables.sales_play_stops = [];
    mgr.is = false;
    auth.ctx = { userId: "rep1", companyId: "co1" };
    const mine = (await (await GET(req())).json()) as { plays: Array<{ id: string }> };
    expect(mine.plays.map((p) => p.id)).toEqual([PID]);
    mgr.is = true;
    const all = (await (await GET(req())).json()) as { plays: Array<{ id: string }> };
    expect(all.plays.map((p) => p.id).sort()).toEqual([PID, PID2].sort());
  });
});
