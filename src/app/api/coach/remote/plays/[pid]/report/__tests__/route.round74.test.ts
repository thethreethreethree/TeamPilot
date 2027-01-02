import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/plays/[pid]/report (gap C-AI-48): through the caller's reads; a failed read is a 500, never a rate. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })) }));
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

const req = () => new Request("http://t/api/coach/remote/plays/x/report") as never;
const P = (pid = PID) => ({ params: Promise.resolve({ pid }) });
const call = (sessionId: string, repId: string) => ({ sessionId, repId, startedAt: "2027-01-05T10:00:00Z", version: 1 });

/**
 * Cross-exam round 74. Tests 1-2 were findings (they failed on 9f4180b68; every launched message now counts). Tests 3-5 PASS on 9f4180b68 and kill mutations
 * the shipped tests let through (the stop is never read; deal status / close dates never filled; call timezone dropped).
 */
beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  db.errors = {};
  db.rpc = [];
  db.tables = {
    // A play that ran 1-7 January and is over.
    sales_plays: [{ id: PID, name: "Budget first", why: null, tracker_ids: [T1, T2], rep_ids: null, starts_on: "2027-01-01", ends_on: "2027-01-07", created_at: "2027-01-01T00:00:00Z" }],
    sales_play_stops: [],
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
    hitsByTracker: new Map([[T1, [{ sessionId: "s1", version: 1 }, { sessionId: "s2", version: 1 }]], [T2, [{ sessionId: "s1", version: 1 }, { sessionId: "s2", version: 1 }]]]),
    smartUnread: new Set(),
  };
});

describe("round 74: a finished play's report after a message is switched off later", () => {
  it("switching a message off in February keeps what reps did in a play that ended 7 January", async () => {
    const before = await (await GET(req(), P())).json();
    expect(before).toMatchObject({ calls: 2, ran: 2 });
    (db.tables.keyword_trackers?.[1] as { active: boolean }).active = false; // switched off weeks after the play ended
    const after = await (await GET(req(), P())).json();
    // The two calls happened, inside the play, with both messages heard (their hits are still stored). A report read "as
    // it was launched" (0619's header) keeps them.
    expect(after.calls).toBe(2);
    expect(after.ran).toBe(2);
  });
  it("the same switch-off keeps the deal comparison for that finished play", async () => {
    db.tables.remote_prospect_calls = [{ session_id: "s1", prospect_id: "d1" }];
    db.tables.remote_prospects_current = [{ id: "d1", status: "open" }];
    (db.tables.keyword_trackers?.[1] as { active: boolean }).active = false;
    const j = await (await GET(req(), P())).json();
    expect(j.deals?.deals).toBe(1);
  });
});

describe("round 74: coverage the shipped tests lack (pass on 9f4180b68)", () => {
  it("a stopped play counts no call at or after its stop (kills: stop row never read)", async () => {
    db.tables.sales_play_stops = [{ stopped_at: "2027-01-05T09:00:00Z" }];
    const j = await (await GET(req(), P())).json();
    expect(j.play.stoppedAt).toBe("2027-01-05T09:00:00Z");
    expect(j.calls).toBe(0);
  });
  it("won deals where it ran beside where it didn't (kills: status / close dates never filled, all calls fed to deals)", async () => {
    // s1 ran the play (both said), s2 did not (only T1); each on its own won deal closed after the call.
    (ad.inputs as { hitsByTracker: Map<string, unknown[]> }).hitsByTracker.set(T2, [{ sessionId: "s1", version: 1 }]);
    (ad.inputs as { calls: unknown[] }).calls.push({ sessionId: "s0", repId: "rep1", startedAt: "2026-12-20T10:00:00Z", version: 1 }); // before launch
    db.tables.remote_prospect_calls = [{ session_id: "s1", prospect_id: "d1" }, { session_id: "s2", prospect_id: "d2" }, { session_id: "s0", prospect_id: "d0" }];
    db.tables.remote_prospects_current = [{ id: "d1", status: "won" }, { id: "d2", status: "won" }, { id: "d0", status: "won" }];
    db.rpc = [{ prospect_id: "d1", closed_at: "2027-01-06T00:00:00Z" }, { prospect_id: "d2", closed_at: "2027-01-06T00:00:00Z" }, { prospect_id: "d0", closed_at: "2027-01-06T00:00:00Z" }];
    const j = await (await GET(req(), P())).json();
    expect(j.deals).toMatchObject({ deals: 2, ran: 1, outcomes: { saidClosed: 1, saidWon: 1, notClosed: 1, notWon: 1 } });
  });
  it("a run after the deal closed is not counted toward its win (kills: close dates never read)", async () => {
    db.tables.remote_prospect_calls = [{ session_id: "s1", prospect_id: "d1" }];
    db.tables.remote_prospects_current = [{ id: "d1", status: "won" }];
    db.rpc = [{ prospect_id: "d1", closed_at: "2027-01-04T00:00:00Z" }];
    const j = await (await GET(req(), P())).json();
    expect(j.deals).toMatchObject({ deals: 1, ran: 1, outcomes: { saidClosed: 0, notClosed: 1, notWon: 1 } });
  });
  it("the end day is the company's calendar day (kills: time zone not passed to playEffectiveness)", async () => {
    const settings = await import("@/lib/schedule/settings");
    (settings.getScheduleSettings as unknown as { mockResolvedValue: (v: unknown) => void }).mockResolvedValue({ timezone: "America/Los_Angeles", workweekStart: 1 });
    // 8 Jan 03:00 UTC is still 7 January in Los Angeles: inside the play.
    (ad.inputs as { calls: Array<{ startedAt: string }> }).calls.forEach((c) => (c.startedAt = "2027-01-08T03:00:00Z"));
    const j = await (await GET(req(), P())).json();
    expect(j.calls).toBe(2);
    (settings.getScheduleSettings as unknown as { mockResolvedValue: (v: unknown) => void }).mockResolvedValue({ timezone: "UTC", workweekStart: 1 });
  });
});
