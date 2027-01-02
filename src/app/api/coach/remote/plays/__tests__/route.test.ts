import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/plays (gap C-AI-48, 0619): who may launch, the same press twice, refusals said plainly, and the live guide. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "r1", companyId: "co1" } as { userId: string; companyId: string } | null, manager: null as null | { userId: string; companyId: string } }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireSalesCoachManager: vi.fn(async () => auth.manager),
    salesCoachManagerOrRefusal: vi.fn(async (_req: unknown, msg: string) => auth.manager ?? NextResponse.json({ error: msg }, { status: 403 })),
  };
});
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: async () => ({ timezone: "UTC", workweekStart: 1, scheduleName: null }), todayInTz: () => "2027-01-10" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const h = vi.hoisted(() => ({
  plays: [] as unknown[],
  stops: [] as unknown[],
  trackers: [] as unknown[],
  insertErr: null as null | { code: string; message: string },
  inserted: [] as Array<Record<string, unknown>>,
  first: null as unknown,
}));
function chain(table: string) {
  const q: Record<string, unknown> = {};
  let inserting = false;
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  q.insert = (row: Record<string, unknown>) => {
    inserting = true;
    if (!h.insertErr) h.inserted.push(row);
    return q;
  };
  q.single = async () => (inserting ? (h.insertErr ? { data: null, error: h.insertErr } : { data: { id: "new-play" }, error: null }) : { data: null, error: null });
  q.maybeSingle = async () => ({ data: h.first, error: null });
  const rows = () => (table === "sales_plays" ? h.plays : table === "sales_play_stops" ? h.stops : h.trackers);
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(res, rej);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (t: string) => chain(t) }) }));

import { GET, POST } from "../route";

const KEY = "5b3c1d2e-aaaa-4bbb-8ccc-0123456789ab";
const T1 = "11111111-1111-4111-8111-111111111111";
const req = (method: string, url = "http://t/api/coach/remote/plays", body?: unknown) => {
  const r = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const launch = { name: "Spring bundle", why: "New pricing", trackerIds: [T1], repIds: null, startsOn: "2027-01-10", endsOn: null, clientKey: KEY };

beforeEach(() => {
  auth.ctx = { userId: "r1", companyId: "co1" };
  auth.manager = null;
  h.plays = [];
  h.stops = [];
  h.trackers = [];
  h.insertErr = null;
  h.inserted = [];
  h.first = null;
});

describe("POST /api/coach/remote/plays", () => {
  it("refuses a rep", async () => {
    const r = await POST(req("POST", undefined, launch));
    expect(r.status).toBe(403);
    expect(h.inserted).toHaveLength(0);
  });
  it("a manager launches, with the press's key", async () => {
    auth.manager = { userId: "m1", companyId: "co1" };
    const r = await POST(req("POST", undefined, launch));
    expect(r.status).toBe(201);
    expect(h.inserted[0]).toMatchObject({ company_id: "co1", name: "Spring bundle", why: "New pricing", tracker_ids: [T1], rep_ids: null, client_key: KEY });
  });
  it("the same press again answers with the first launch, never a second play", async () => {
    auth.manager = { userId: "m1", companyId: "co1" };
    h.insertErr = { code: "23505", message: "duplicate key sales_plays_once" };
    h.first = { id: "first-play" };
    const r = await POST(req("POST", undefined, launch));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id: "first-play", already: true });
  });
  it("says plainly when a message isn't live any more", async () => {
    auth.manager = { userId: "m1", companyId: "co1" };
    h.insertErr = { code: "23514", message: "RSS: every message in a play must be a live tracker of the company" };
    const r = await POST(req("POST", undefined, launch));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/switched off or is still a draft/);
  });
  it("refuses an end day before the start day before writing", async () => {
    auth.manager = { userId: "m1", companyId: "co1" };
    const r = await POST(req("POST", undefined, { ...launch, endsOn: "2027-01-01" }));
    expect(r.status).toBe(400);
    expect(h.inserted).toHaveLength(0);
  });
});

describe("GET /api/coach/remote/plays?live=1", () => {
  it("returns only the plays on today for the caller, with a keyword message's phrases and no smart phrases", async () => {
    h.plays = [
      { id: "p-on", name: "On for everyone", why: null, tracker_ids: ["t1", "t2"], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" },
      { id: "p-other", name: "For someone else", why: null, tracker_ids: ["t1"], rep_ids: ["r2"], starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" },
      { id: "p-later", name: "Not yet", why: null, tracker_ids: ["t1"], rep_ids: null, starts_on: "2027-02-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" },
      { id: "p-stopped", name: "Stopped", why: null, tracker_ids: ["t1"], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" },
    ];
    h.stops = [{ play_id: "p-stopped", stopped_at: "2027-01-05T00:00:00Z" }];
    h.trackers = [
      { id: "t1", name: "Bundle", phrases: ["spring bundle"], side: "rep", kind: "keyword", active: true, draft: false },
      { id: "t2", name: "Next step", phrases: ["Agree a next step"], side: "any", kind: "smart", active: true, draft: false },
    ];
    const r = await GET(req("GET", "http://t/api/coach/remote/plays?live=1"));
    const j = await r.json();
    expect(j.plays.map((p: { id: string }) => p.id)).toEqual(["p-on"]);
    expect(j.plays[0].messages).toEqual([
      { id: "t1", name: "Bundle", kind: "keyword", phrases: ["spring bundle"], side: "rep" },
      { id: "t2", name: "Next step", kind: "smart", phrases: [], side: "any" },
    ]);
  });
  it("leaves out a message switched off since the launch", async () => {
    h.plays = [{ id: "p-on", name: "On", why: null, tracker_ids: ["t1", "t2"], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" }];
    h.trackers = [
      { id: "t1", name: "Bundle", phrases: ["spring bundle"], side: "rep", kind: "keyword", active: true, draft: false },
      { id: "t2", name: "Old", phrases: ["old"], side: "rep", kind: "keyword", active: false, draft: false },
    ];
    const j = await (await GET(req("GET", "http://t/api/coach/remote/plays?live=1"))).json();
    expect(j.plays[0].messages.map((m: { id: string }) => m.id)).toEqual(["t1"]);
  });
});

describe("GET /api/coach/remote/plays", () => {
  it("lists every play with its status and whether the caller can launch", async () => {
    auth.manager = { userId: "m1", companyId: "co1" };
    h.plays = [{ id: "p1", name: "Ended", why: null, tracker_ids: ["t1"], rep_ids: ["r1"], starts_on: "2027-01-01", ends_on: "2027-01-05", created_at: "2027-01-01T00:00:00Z", created_by: "m1" }];
    h.trackers = [{ id: "t1", name: "Bundle", phrases: ["x"], side: "rep", kind: "keyword", active: true, draft: false }];
    const j = await (await GET(req("GET"))).json();
    expect(j.canManage).toBe(true);
    expect(j.plays[0]).toMatchObject({ id: "p1", status: "ended", repIds: ["r1"], messages: [{ id: "t1", name: "Bundle", live: true }] });
  });
  it("a rep's list holds only the plays meant for them; a manager's holds every one (review round 76)", async () => {
    const row = (id: string, rep_ids: string[] | null) => ({ id, name: id, why: null, tracker_ids: [], rep_ids, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" });
    h.plays = [row("mine", ["r1", "r2", "r3"]), row("everyone", null), row("theirs", ["r2"])];
    const rep = await (await GET(req("GET"))).json();
    expect(rep.canManage).toBe(false);
    expect(rep.plays.map((p: { id: string }) => p.id)).toEqual(["mine", "everyone"]);
    // Never who else a play names (cross-exam round 77).
    expect(rep.plays.map((p: { repIds: string[] | null }) => p.repIds)).toEqual([["r1"], null]);
    auth.manager = { userId: "m1", companyId: "co1" };
    const mgr = await (await GET(req("GET"))).json();
    expect(mgr.plays.map((p: { id: string }) => p.id)).toEqual(["mine", "everyone", "theirs"]);
    expect(mgr.plays.map((p: { repIds: string[] | null }) => p.repIds)).toEqual([["r1", "r2", "r3"], null, ["r2"]]);
  });
});
