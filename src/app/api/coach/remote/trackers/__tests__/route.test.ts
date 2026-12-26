import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/trackers (RSS Phase 3, migration 0276). Pins: only managers write; the company and author
 * are the manager's, never the body's; phrases are validated; deactivating names the company in the write; and
 * "scan recent calls" only scans reps the reporting tree lets this manager see.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterReps: vi.fn(async (_r: unknown, ids: string[]) => ids), treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids) }));
vi.mock("@/lib/coach/remote/trackerScan", () => ({ scanSessionTrackers: vi.fn(async () => 2) }));
vi.mock("@/lib/coach/remote/smartTrackerScan", () => ({ scanSmartTrackers: vi.fn(async () => 1) }));
// after() runs once the response is sent; outside Next's request scope the test collects and runs it by hand.
const later = vi.hoisted(() => ({ fns: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => void later.fns.push(fn) }));

const db = vi.hoisted(() => ({
  inserts: [] as Array<Record<string, unknown>>,
  updates: [] as Array<{ patch: Record<string, unknown>; filters: Array<[string, unknown]> }>,
  sessions: [] as Array<{ id: string; agent_id: string; session_kind?: string | null; started_at?: string | null }>,
  smartOn: 0,
  updateFound: true,
  ranges: [] as Array<[string, string, unknown]>, // 0344: gte/lt on the backfill list
  read: { kind: "keyword", draft: true, active: true } as Record<string, unknown>, // a plain read (0352 publish)
  insertError: null as null | { code: string; message: string }, // 0423: a duplicate ready-made tracker
  tz: "UTC", // companies.timezone (2026-12-06: tracker dates are the company's calendar days)
  published: {} as Record<string, unknown>, // the row a Go-live update returns (2026-12-08: kind, stages)
}));
// Each call's deal stage at its start (0420), as the scan reads it; null = no deal. "failed" = the read failed.
const stg = vi.hoisted(() => ({ at: {} as Record<string, string | null>, failed: false, asked: 0 }));
vi.mock("@/lib/coach/remote/trackerContext", () => ({
  stagesAtCalls: vi.fn(async (_db: unknown, _co: string, calls: Array<{ id: string }>) => {
    stg.asked += 1;
    return stg.failed ? "failed" : new Map(calls.map((c) => [c.id, stg.at[c.id] ?? null]));
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let patch: Record<string, unknown> | null = null;
      let span: [number, number] | null = null; // the scan's paged list (2026-12-15)
      const b: Record<string, unknown> = {};
      b.range = (f: number, t: number) => ((span = [f, t]), b);
      let lim = Infinity;
      for (const m of ["select", "in", "neq", "order"]) b[m] = () => b;
      b.limit = (n: number) => ((lim = n), b);
      b.eq = (k: string, v: unknown) => (filters.push([k, v]), b);
      b.gte = (k: string, v: unknown) => (db.ranges.push(["gte", k, v]), b);
      b.lt = (k: string, v: unknown) => (db.ranges.push(["lt", k, v]), b);
      b.insert = (row: Record<string, unknown>) => (db.inserts.push(row), b);
      b.update = (p: Record<string, unknown>) => ((patch = p), b);
      b.maybeSingle = async () => {
        if (table === "companies") return { data: { timezone: db.tz, workweek_start: 1, schedule_name: null }, error: null };
        if (patch) {
          db.updates.push({ patch, filters: [...filters] });
          return { data: db.updateFound ? { id: "t1", ...db.published } : null, error: null };
        }
        if (db.insertError) return { data: null, error: db.insertError };
        return { data: { id: "t-new", ...db.read }, error: null };
      };
      b.then = (res: (v: unknown) => unknown) => res({ data: span ? db.sessions.slice(span[0], span[1] + 1) : db.sessions.slice(0, lim), count: db.smartOn, error: null });
      return b;
    },
  }),
}));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { scanSessionTrackers } from "@/lib/coach/remote/trackerScan";
import { scanSmartTrackers } from "@/lib/coach/remote/smartTrackerScan";
import { GET, POST, PATCH } from "../route";
import { createClient } from "@/lib/supabase/server";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const req = (body: unknown, method = "POST") =>
  new Request("http://t/api/coach/remote/trackers", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const MGR = { userId: "mgr1", companyId: "co1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.inserts = [];
  db.updates = [];
  db.sessions = [];
  db.tz = "UTC";
  db.smartOn = 0;
  later.fns = [];
  db.read = { kind: "keyword", draft: true, active: true };
  db.updateFound = true;
  db.ranges = [];
  db.insertError = null;
  mock(requireSalesCoachManager).mockResolvedValue(MGR);
});

describe("POST /api/coach/remote/trackers", () => {
  it("a non-manager is refused and nothing is written", async () => {
    mock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await POST(req({ name: "C", phrases: ["spectrum"] }))).status).toBe(403);
    expect(db.inserts).toEqual([]);
  });

  it("creates with the manager's company and id and normalised phrases, ignoring the body's", async () => {
    const res = await POST(req({ name: "Competitors", phrases: ["  Spectrum ", "spectrum", "XFINITY"], side: "customer", company_id: "evil" }));
    expect(res.status).toBe(201);
    expect(db.inserts).toEqual([
      { company_id: "co1", name: "Competitors", phrases: ["spectrum", "xfinity"], side: "customer", kind: "keyword", within_first_seconds: null, within_last_seconds: null, window_percent: null, window_from: null, stages: null, starts_on: null, ends_on: null, channels: null, draft: false, created_by: "mgr1" },
    ]);
  });

  it("call types (0361): one type is stored; both, or none sent, mean no limit; anything else is refused", async () => {
    await POST(req({ name: "Screen", phrases: ["share my screen"], channels: ["video"] }));
    expect(db.inserts[0]).toMatchObject({ channels: ["video"] });
    db.inserts = [];
    await POST(req({ name: "Both", phrases: ["spectrum"], channels: ["phone", "video"] }));
    expect(db.inserts[0]).toMatchObject({ channels: null });
    expect((await POST(req({ name: "Bad", phrases: ["xx"], channels: ["in_person"] }))).status).toBe(400);
  });

  it("a window in minutes is stored in seconds (0335); none means the whole call", async () => {
    await POST(req({ name: "Disclosure", phrases: ["recorded line"], side: "rep", withinFirstMinutes: 2 }));
    expect(db.inserts[0]).toMatchObject({ within_first_seconds: 120 });
    db.inserts = [];
    await POST(req({ name: "Comp", phrases: ["spectrum"] }));
    expect(db.inserts[0]).toMatchObject({ within_first_seconds: null });
    expect((await POST(req({ name: "Bad", phrases: ["xx"], withinFirstMinutes: 0.1 }))).status).toBe(400);
  });

  it("0420 (Phase 16c): the last 25% of a call at chosen deal stages is stored; two windows, or a share without a side, are refused", async () => {
    await POST(req({ name: "Ask for the sale", phrases: ["sign up today"], side: "rep", windowPercent: 25, windowFrom: "last", stages: [" Proposal ", "proposal", "Demo"] }));
    expect(db.inserts[0]).toMatchObject({ within_first_seconds: null, within_last_seconds: null, window_percent: 25, window_from: "last", stages: ["Proposal", "Demo"] });
    db.inserts = [];
    await POST(req({ name: "Wrap", phrases: ["next steps"], withinLastMinutes: 3 }));
    expect(db.inserts[0]).toMatchObject({ within_last_seconds: 180 });
    db.inserts = [];
    expect((await POST(req({ name: "Bad", phrases: ["xx"], withinFirstMinutes: 2, withinLastMinutes: 2 }))).status).toBe(400);
    expect((await POST(req({ name: "Bad", phrases: ["xx"], windowPercent: 25 }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });

  it("a keyword phrase over 80 characters is a 400, as Preview would refuse it (review 2026-12-20)", async () => {
    const res = await POST(req({ name: "Disclosure", phrases: ["x".repeat(81)], side: "rep" }));
    expect(res.status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  it("a one-character phrase is a 400 with the reason", async () => {
    const res = await POST(req({ name: "C", phrases: ["a"] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/too short/);
  });

  it("scan only scans calls of reps the tree lets this manager see", async () => {
    db.sessions = [{ id: "s1", agent_id: "r1" }, { id: "s2", agent_id: "r-outside" }];
    mock(treeFilterRepsChecked).mockResolvedValueOnce(["r1"]);
    const res = await POST(req({ action: "scan" }));
    expect(await res.json()).toEqual({ scanned: 1, hits: 2 });
    expect(mock(scanSessionTrackers).mock.calls.map((c) => c[0])).toEqual(["s1"]);
  });

  it("scan reaches past the company's newest 50 to the manager's own calls, and skips meetings (2026-12-15)", async () => {
    // 50 newer calls by reps outside the team, then a meeting and a sales call of the manager's rep.
    db.sessions = [
      ...Array.from({ length: 50 }, (_, i) => ({ id: `o${i}`, agent_id: "r-outside", session_kind: "sales" })),
      { id: "m1", agent_id: "r1", session_kind: "meeting" },
      { id: "s-mine", agent_id: "r1", session_kind: "sales" },
    ];
    mock(treeFilterRepsChecked).mockImplementation(async (_r: unknown, ids: string[]) => ids.filter((x) => x === "r1"));
    const res = await POST(req({ action: "scan" }));
    expect(await res.json()).toEqual({ scanned: 1, hits: 2 });
    expect(mock(scanSessionTrackers).mock.calls.map((c) => c[0])).toEqual(["s-mine"]);
  });

  it("scan stops at 50 of the manager's calls", async () => {
    db.sessions = Array.from({ length: 120 }, (_, i) => ({ id: `s${i}`, agent_id: "r1", session_kind: "sales" }));
    mock(treeFilterRepsChecked).mockImplementation(async (_r: unknown, ids: string[]) => ids);
    const res = await POST(req({ action: "scan" }));
    expect((await res.json()).scanned).toBe(50);
    expect(mock(scanSessionTrackers).mock.calls.map((c) => c[0])).toEqual(Array.from({ length: 50 }, (_, i) => `s${i}`));
  });

  it("a failed tree check is a 503, not a scan of no calls (review 2026-12-14)", async () => {
    db.sessions = [{ id: "s1", agent_id: "r1" }];
    mock(treeFilterRepsChecked).mockResolvedValueOnce(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ action: "scan" }));
    expect(res.status).toBe(503);
    expect(scanSessionTrackers).not.toHaveBeenCalled();
  });
});

describe("POST — smart trackers (0329)", () => {
  it("saves the examples as written (trimmed, deduped), then reads the last visible SALES calls for that tracker alone", async () => {
    db.sessions = [
      { id: "s1", agent_id: "r1", session_kind: "sales" },
      { id: "m1", agent_id: "r1", session_kind: "meeting" },
      { id: "s2", agent_id: "r-outside", session_kind: "sales" },
      { id: "s3", agent_id: "r1", session_kind: null },
    ];
    mock(treeFilterRepsChecked).mockResolvedValueOnce(["r1"]);
    const res = await POST(req({ name: "Locked in", kind: "smart", side: "customer", phrases: ["  We're locked into a contract ", "We're locked into a contract", "Our deal ends in June"] }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "t-new", backfilling: 2 });
    expect(db.inserts).toEqual([
      { company_id: "co1", name: "Locked in", phrases: ["We're locked into a contract", "Our deal ends in June"], side: "customer", kind: "smart", within_first_seconds: null, within_last_seconds: null, window_percent: null, window_from: null, stages: null, starts_on: null, ends_on: null, channels: null, draft: false, created_by: "mgr1" },
    ]);
    expect(scanSmartTrackers).not.toHaveBeenCalled(); // nothing before the response
    for (const f of later.fns) await f();
    expect(mock(scanSmartTrackers).mock.calls.map((c) => [c[0], c[2]])).toEqual([
      ["s1", { onlyTrackerId: "t-new" }],
      ["s3", { onlyTrackerId: "t-new" }],
    ]);
  });

  it("the backfill reaches past the company's newest calls to the manager's own (review 2026-12-20)", async () => {
    db.sessions = [
      ...Array.from({ length: 60 }, (_, i) => ({ id: `o${i}`, agent_id: "r-outside", session_kind: "sales" })),
      { id: "s-mine1", agent_id: "r1", session_kind: "sales" },
      { id: "s-mine2", agent_id: "r1", session_kind: "sales" },
    ];
    mock(treeFilterRepsChecked).mockImplementation(async (_r: unknown, ids: string[]) => ids.filter((x) => x === "r1"));
    const res = await POST(req({ name: "Locked in", kind: "smart", side: "customer", phrases: ["We're locked into a contract"] }));
    expect(await res.json()).toEqual({ id: "t-new", backfilling: 2 });
  });
  it("the 11th smart tracker is refused with how to make room; nothing is written", async () => {
    db.smartOn = 10;
    const res = await POST(req({ name: "One more", kind: "smart", phrases: ["Can you call me next week"] }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/switch one off/);
    expect(db.inserts).toEqual([]);
  });

  it("an example too short to mean anything is a 400", async () => {
    const res = await POST(req({ name: "X", kind: "smart", phrases: ["ok"] }));
    expect(res.status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
});

describe("PATCH /api/coach/remote/trackers", () => {
  it("deactivates, scoped to the manager's company", async () => {
    const res = await PATCH(req({ id: "11111111-1111-4111-8111-111111111111" }, "PATCH"));
    expect(res.status).toBe(200);
    expect(db.updates[0]).toEqual({
      patch: { active: false },
      filters: [["id", "11111111-1111-4111-8111-111111111111"], ["company_id", "co1"]],
    });
  });

  it("another company's tracker is a 404", async () => {
    db.updateFound = false;
    expect((await PATCH(req({ id: "11111111-1111-4111-8111-111111111111" }, "PATCH"))).status).toBe(404);
  });
});

describe("POST — start and end dates (0344, F11.5)", () => {
  it("stores the dates; an end before the start is refused and nothing is written", async () => {
    expect((await POST(req({ name: "Campaign", phrases: ["promo"], startsOn: "2026-12-01", endsOn: "2026-12-31" }))).status).toBe(201);
    expect(db.inserts[0]).toMatchObject({ starts_on: "2026-12-01", ends_on: "2026-12-31" });
    db.inserts = [];
    expect((await POST(req({ name: "Bad", phrases: ["promo"], startsOn: "2026-12-31", endsOn: "2026-12-01" }))).status).toBe(400);
    expect((await POST(req({ name: "Bad", phrases: ["promo"], startsOn: "Dec 1" }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  it("a dated smart tracker reads back only calls inside its dates (end = through that whole day)", async () => {
    db.sessions = [{ id: "s1", agent_id: "r1", started_at: "2026-11-15T12:00:00Z" }, { id: "s0", agent_id: "r1", started_at: "2026-10-31T12:00:00Z" }];
    const res = await POST(req({ name: "Locked", phrases: ["We're locked in"], kind: "smart", startsOn: "2026-11-01", endsOn: "2026-11-15" }));
    expect(res.status).toBe(201);
    expect((await res.json()).backfilling).toBe(1);
    // The read is a day wider each side; each call is then placed on the company's calendar.
    expect(db.ranges).toEqual([
      ["gte", "started_at", "2026-10-31T00:00:00.000Z"],
      ["lt", "started_at", "2026-11-17T00:00:00.000Z"],
    ]);
  });
  it("the dates are the company's calendar days, not UTC days (2026-12-06)", async () => {
    db.tz = "America/New_York";
    db.sessions = [
      { id: "in-late", agent_id: "r1", started_at: "2026-11-16T03:00:00Z" }, // 22:00 on 15 Nov in New York: inside
      { id: "out-next", agent_id: "r1", started_at: "2026-11-16T06:00:00Z" }, // 01:00 on 16 Nov: after the end
      { id: "out-before", agent_id: "r1", started_at: "2026-11-01T03:00:00Z" }, // 23:00 on 31 Oct: before the start
      { id: "in-first", agent_id: "r1", started_at: "2026-11-01T05:00:00Z" }, // 01:00 on 1 Nov: inside
      { id: "no-start", agent_id: "r1", started_at: null }, // can't be placed
    ];
    const res = await POST(req({ name: "Locked", phrases: ["We're locked in"], kind: "smart", startsOn: "2026-11-01", endsOn: "2026-11-15" }));
    expect((await res.json()).backfilling).toBe(2);
    later.fns.forEach((f) => void f());
    await Promise.resolve();
    expect(vi.mocked(scanSmartTrackers).mock.calls.map((c) => c[0])).toEqual(["in-late", "in-first"]);
  });
});

describe("draft trackers (0352, F11.4)", () => {
  beforeEach(() => mock(requireSalesCoachManager).mockResolvedValue(MGR));

  it("a draft is saved as a draft, and a smart draft reads no calls and isn't held to the cap", async () => {
    db.smartOn = 99; // over the cap: a draft doesn't count against it
    db.sessions = [{ id: "c1", agent_id: "r1" }];
    const res = await POST(req({ name: "Locked in", phrases: ["We're locked into a contract"], side: "customer", kind: "smart", draft: true }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "t-new", draft: true });
    expect(db.inserts[0]).toMatchObject({ draft: true, kind: "smart" });
    expect(later.fns).toHaveLength(0); // no backfill
  });

  it("going live updates only a draft that is still on, in the manager's company", async () => {
    const res = await PATCH(req({ id: "11111111-1111-4111-8111-111111111111", action: "publish" }, "PATCH"));
    expect(res.status).toBe(200);
    const u = db.updates.at(-1)!;
    expect(u.patch).toEqual({ draft: false });
    expect(u.filters).toEqual(expect.arrayContaining([["company_id", "co1"], ["draft", true], ["active", true]]));
  });

  it("going live on something that isn't a live-able draft is a 404, not a silent success", async () => {
    db.updateFound = false;
    const res = await PATCH(req({ id: "11111111-1111-4111-8111-111111111111", action: "publish" }, "PATCH"));
    db.updateFound = true;
    expect(res.status).toBe(404);
  });

  it("switching off is still the default PATCH", async () => {
    await PATCH(req({ id: "11111111-1111-4111-8111-111111111111" }, "PATCH"));
    expect(db.updates.at(-1)!.patch).toEqual({ active: false });
  });

  it("a second Go live on a smart tracker already live is a 404, not the cap's 409 (review 2026-11-26)", async () => {
    db.read = { kind: "smart", draft: false, active: true };
    db.smartOn = 99;
    const res = await PATCH(req({ id: "11111111-1111-4111-8111-111111111111", action: "publish" }, "PATCH"));
    expect(res.status).toBe(404);
  });
});

describe("ready-made trackers (0423, F11.7)", () => {
  it("switching one on takes its name, words and side from the pack — never the browser", async () => {
    const res = await POST(req({ builtinKey: "pricing" }));
    expect(res.status).toBe(201);
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0]).toMatchObject({ company_id: "co1", name: "Pricing talk", side: "any", kind: "keyword", builtin_key: "pricing", created_by: "mgr1" });
    expect(db.inserts[0]!.phrases).toContain("how much");
  });
  it("extra fields (words, a name) are refused — a ready-made tracker can't be edited on the way in", async () => {
    expect((await POST(req({ builtinKey: "pricing", phrases: ["cheap"] }))).status).toBe(400);
    expect((await POST(req({ builtinKey: "not_a_pack_key" }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  it("a second copy while one is on is 'already on' (409), not a 500", async () => {
    db.insertError = { code: "23505", message: "duplicate key" };
    const res = await POST(req({ builtinKey: "timing" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already on/);
  });
  it("a rep can't switch one on", async () => {
    mock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await POST(req({ builtinKey: "pricing" }))).status).toBe(403);
  });
});

/** 0426 (F11.2): a question tracker is a smart tracker with one question; it counts toward the smart cap. */
describe("POST — question trackers (0426)", () => {
  it("stores one question as a smart tracker with mode 'question'", async () => {
    const res = await POST(req({ name: "Contract", kind: "smart", mode: "question", side: "customer", phrases: ["Did the customer say they're tied into a contract?"] }));
    expect(res.status).toBe(201);
    expect(db.inserts[0]).toMatchObject({ name: "Contract", kind: "smart", mode: "question", side: "customer", phrases: ["Did the customer say they're tied into a contract?"] });
  });
  it("an examples tracker sends no mode column (an environment without 0426 still saves it)", async () => {
    await POST(req({ name: "Later", kind: "smart", phrases: ["Can you call me next week"] }));
    expect(db.inserts[0]).not.toHaveProperty("mode");
  });
  it("refuses a question on a keyword tracker, two questions, or one too short; nothing is written", async () => {
    for (const body of [
      { name: "Q", kind: "keyword", mode: "question", phrases: ["Did they mention a contract?"] },
      { name: "Q", kind: "smart", mode: "question", phrases: ["Did they mention a contract?", "Did they mention a price?"] },
      { name: "Q", kind: "smart", mode: "question", phrases: ["Contract?"] },
    ]) expect((await POST(req(body))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  it("counts toward the smart-tracker cap", async () => {
    db.smartOn = 10;
    expect((await POST(req({ name: "Q", kind: "smart", mode: "question", phrases: ["Did the customer bring up a competitor?"] }))).status).toBe(409);
  });
});

describe("GET — today on the company's calendar (2026-12-06)", () => {
  it("returns today in the company's zone, so the list's 'ended' matches when counting stops", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T03:00:00Z")); // still 1 Dec in New York
    try {
      db.tz = "America/New_York";
      mock(resolveApiAuth).mockResolvedValue(MGR);
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      mock(createClient).mockResolvedValue({ from: () => q });
      const body = await (await GET(new Request("http://t/api/coach/remote/trackers") as never)).json();
      expect(body.today).toBe("2026-12-01");
      db.tz = "UTC";
      expect((await (await GET(new Request("http://t/api/coach/remote/trackers") as never)).json()).today).toBe("2026-12-02");
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * A staged smart tracker (0420) reads back only calls at its stages — the scan would skip the others, so they'd waste
 * the backfill's places and overstate "backfilling" (2026-12-08).
 */
describe("smart backfill of a staged tracker", () => {
  beforeEach(() => {
    mock(requireSalesCoachManager).mockResolvedValue(MGR);
    stg.at = { d1: "Demo", p1: "Proposal", d2: " demo ", n1: null };
    stg.failed = false;
    stg.asked = 0;
    db.published = {};
    db.sessions = ["d1", "p1", "d2", "n1"].map((id) => ({ id, agent_id: "r1", session_kind: "sales" }));
  });
  it("on create: only the calls at its stages are queued", async () => {
    const res = await POST(req({ name: "Price at demo", kind: "smart", phrases: ["What does it cost"], stages: ["Demo"] }));
    expect((await res.json()).backfilling).toBe(2);
    later.fns.forEach((f) => void f());
    await Promise.resolve();
    expect(vi.mocked(scanSmartTrackers).mock.calls.map((c) => c[0])).toEqual(["d1", "d2"]);
  });
  it("an unstaged smart tracker doesn't read stages and queues every call", async () => {
    const res = await POST(req({ name: "Price", kind: "smart", phrases: ["What does it cost"] }));
    expect((await res.json()).backfilling).toBe(4);
    expect(stg.asked).toBe(0);
  });
  it("a failed stage read keeps the list (the scan still checks each call)", async () => {
    stg.failed = true;
    const res = await POST(req({ name: "Price at demo", kind: "smart", phrases: ["What does it cost"], stages: ["Demo"] }));
    expect((await res.json()).backfilling).toBe(4);
  });
  it("on Go live: the draft's stages cut the list too", async () => {
    db.published = { kind: "smart", stages: ["Proposal"] };
    const res = await PATCH(req({ id: "11111111-1111-4111-8111-111111111111", action: "publish" }, "PATCH"));
    expect((await res.json()).backfilling).toBe(1);
  });
});
