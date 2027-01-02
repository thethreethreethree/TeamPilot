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

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  db.errors = {};
  db.rpc = [];
  db.tables = {
    sales_plays: [{ id: PID, name: "Budget first", why: null, tracker_ids: [T1, T2], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z" }],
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
    hitsByTracker: new Map([[T1, [{ sessionId: "s1", version: 1 }, { sessionId: "s2", version: 1 }]], [T2, [{ sessionId: "s1", version: 1 }]]]),
    smartUnread: new Set(),
  };
});

describe("play report", () => {
  it("signed out is a 401; a malformed or unseen play is a 404", async () => {
    auth.ctx = null;
    expect((await GET(req(), P())).status).toBe(401);
    auth.ctx = { userId: "mgr1", companyId: "co1" };
    expect((await GET(req(), P("nope"))).status).toBe(404);
    db.tables.sales_plays = [];
    expect((await GET(req(), P())).status).toBe(404);
  });
  it("counts calls that said every message as runs, per message and per rep", async () => {
    const r = await GET(req(), P());
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ calls: 2, ran: 1, rate: 0.5, switchedOff: [] });
    expect(j.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ trackerId: T1, name: "Ask for the budget", said: 2 }),
      expect.objectContaining({ trackerId: T2, name: "Name the next step", said: 1 }),
    ]));
    expect(j.reps).toEqual(expect.arrayContaining([
      expect.objectContaining({ repId: "rep1", name: "Ana Rep", calls: 1, ran: 1 }),
      expect.objectContaining({ repId: "rep2", name: "Ben Rep", calls: 1, ran: 0 }),
    ]));
  });
  it("a message switched off since the launch is named, and the calls made while it listened still count (supervisor round 74)", async () => {
    (db.tables.keyword_trackers?.[1] as { active: boolean }).active = false;
    const j = await (await GET(req(), P())).json();
    expect(j.switchedOff).toEqual([{ trackerId: T2, name: "Name the next step", at: null }]);
    expect(j).toMatchObject({ calls: 2, ran: 1 });
  });
  // Review round 75: switched off before these calls (0621 deactivated_at), the message isn't asked of them; they're
  // judged on the message still on, as the rep's live guide showed them, and the report names when it went off.
  it("calls after a message was switched off are judged on the messages still on, and the report says when", async () => {
    Object.assign(db.tables.keyword_trackers![1] as object, { active: false, deactivated_at: "2027-01-05T09:00:00Z" });
    const j = await (await GET(req(), P())).json();
    expect(j.switchedOff).toEqual([{ trackerId: T2, name: "Name the next step", at: "2027-01-05T09:00:00Z" }]);
    expect(j).toMatchObject({ calls: 2, ran: 2, rate: 1 });
    expect(j.messages.find((m: { trackerId: string }) => m.trackerId === T2)).toMatchObject({ calls: 0, said: 0, rate: null });
  });
  it.each(["sales_plays", "keyword_trackers", "remote_prospect_calls", "profiles"])("a failed read of %s is a 500, never a lower rate", async (t) => {
    db.errors[t] = { message: "boom" };
    const r = await GET(req(), P());
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "Couldn't build this play's report." });
  });
  it("the calls read failing is a 500", async () => {
    ad.inputs = null;
    expect((await GET(req(), P())).status).toBe(500);
  });
});
