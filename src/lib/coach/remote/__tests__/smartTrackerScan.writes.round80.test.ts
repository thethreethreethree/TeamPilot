import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 80 (cross-exam F4, supervisor improve 1 and 2; proofs adopted from xr80): the grouped smart read's
 * save-failure paths; the trackers a scan couldn't read named on its row (0627), so the ones it did read keep the call on
 * every rescan; and a "not read yet" row before the first read, so a scan the route cuts off leaves the call unread.
 */
const ai = vi.hoisted(() => ({ calls: [] as Array<{ userMessage: string }>, answers: [] as string[], hold: null as null | Promise<void> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({
  smartTrackerCoach: vi.fn(async (a: { userMessage: string }) => {
    ai.calls.push(a);
    if (ai.hold) await ai.hold;
    return { text: ai.answers.shift() ?? '{"hits":[]}', suppressed: false };
  }),
}));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));
import { scanSmartTrackers } from "../smartTrackerScan";
import { unreadFor, unreadSmartCalls } from "../smartScans";

type Scan = { id: number; session_id: string; ok: boolean; unread_tracker_ids?: string[] };
function fake(opts: { trackers: unknown[]; failInsert?: (rows: Array<{ tracker_id: string }>) => boolean }) {
  const inserts: unknown[] = [];
  const scans: Scan[] = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    const own: { active?: boolean; gt?: string; limit?: number } = {};
    for (const m of ["select", "order", "range", "in"]) b[m] = () => b;
    b.limit = (n: number) => ((own.limit = n), b);
    b.eq = (k: string, v: unknown) => (k === "active" && (own.active = v as boolean), b);
    b.gt = (_k: string, v: string) => ((own.gt = v), b);
    b.maybeSingle = async () => ({ data: S, error: null });
    const trackersFor = () =>
      (opts.trackers as Array<{ active?: boolean; deactivated_at?: string | null }>)
        .filter((t) => (own.active === false ? t.active === false && (!own.gt || String(t.deactivated_at ?? "") > own.gt) : own.active === true ? t.active !== false : true))
        .slice(0, own.limit ?? Infinity);
    b.then = (res: (v: unknown) => unknown) =>
      res({ data: table === "keyword_trackers" ? trackersFor() : table === "tracker_hits" ? [] : table === "smart_tracker_scans" ? scans : SEGS, error: null });
    b.insert = async (rows: unknown) => {
      if (table === "smart_tracker_scans") {
        scans.push({ id: scans.length + 1, ...(rows as Omit<Scan, "id">) });
        return { error: null };
      }
      if (opts.failInsert?.(rows as Array<{ tracker_id: string }>)) return { error: { code: "57014", message: "timeout" } };
      inserts.push(rows);
      return { error: null };
    };
    return b;
  };
  return { db: { from } as never, inserts, scans };
}
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z", audio_started_at: null };
const SEGS = [{ speaker: "customer", text: "Honestly our Comcast deal doesn't end till June", seq: 3, spoken_at: "2026-11-15T10:01:05.000Z", version: 2 }];
const tr = (id: string, active: boolean, off: string | null) => ({ id, name: `N-${id}`, phrases: ["We're locked into a contract"], side: "customer", kind: "smart", active, deactivated_at: off });
const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
const offN = (n: number) => Array.from({ length: n }, (_, i) => tr(`off${String(i).padStart(2, "0")}`, false, `2026-11-${String(16 + (i % 10))}T00:00:00.000Z`));
const hit = '{"hits":[{"tracker":1,"line":3,"example":1}]}';

beforeEach(() => {
  ai.calls = [];
  ai.answers = [];
  ai.hold = null;
});

describe("grouped smart read: a group's hits failing to save", () => {
  it("a later group: the call is unread for that group's trackers only", async () => {
    ai.answers = [hit, hit];
    const { db, scans } = fake({ trackers: [...live, ...offN(5)], failInsert: (rows) => rows.some((r) => r.tracker_id.startsWith("off")) });
    expect(await scanSmartTrackers("s1", db)).toBe(1);
    expect(scans.map((s) => s.ok)).toEqual([false, false]);
    expect(scans[1]!.unread_tracker_ids?.slice().sort()).toEqual(["off00", "off01", "off02", "off03", "off04"]);
    const u = await unreadSmartCalls(db, ["s1"]);
    expect(unreadFor(u, "off02")?.has("s1")).toBe(true);
    expect(unreadFor(u, "live0")?.has("s1")).toBe(false);
  });
  it("the live group: the scan fails, reads no further group, and the call is unread for every smart tracker", async () => {
    ai.answers = [hit, hit];
    const { db, scans } = fake({ trackers: [...live, ...offN(5)], failInsert: (rows) => rows.some((r) => r.tracker_id.startsWith("live")) });
    expect(await scanSmartTrackers("s1", db)).toBeNull();
    expect(ai.calls).toHaveLength(1);
    expect(scans.map((s) => s.ok)).toEqual([false, false]);
    expect(scans[1]).not.toHaveProperty("unread_tracker_ids");
    const u = await unreadSmartCalls(db, ["s1"]);
    expect(unreadFor(u, "live3")?.has("s1")).toBe(true);
  });
});

describe("the read cap: only the trackers past it leave the call out", () => {
  it("every rescan names the same tracker past the cap; the live trackers count the call", async () => {
    const f = fake({ trackers: [...live, ...offN(21)] });
    ai.answers = [hit];
    await scanSmartTrackers("s1", f.db);
    await scanSmartTrackers("s1", f.db); // a rescan (relabel, trim, notes refresh)
    expect(f.scans.map((s) => s.ok)).toEqual([false, false, false, false]);
    expect(f.scans[3]!.unread_tracker_ids).toHaveLength(1);
    const u = await unreadSmartCalls(f.db, ["s1"]);
    const past = f.scans[3]!.unread_tracker_ids![0]!;
    expect(unreadFor(u, past)?.has("s1")).toBe(true);
    for (const t of [...live.map((x) => x.id), "off00"].filter((id) => id !== past)) expect(unreadFor(u, t)?.has("s1")).toBe(false);
  });
});

describe("a scan cut off mid-read (the route runs out of time)", () => {
  it("leaves the call unread: the row before the first read stands until a scan finishes", async () => {
    let release!: () => void;
    ai.hold = new Promise<void>((r) => (release = r));
    const f = fake({ trackers: live });
    const running = scanSmartTrackers("s1", f.db);
    await vi.waitFor(() => expect(ai.calls).toHaveLength(1));
    // Mid-read: only the "not read yet" row, so every smart tracker leaves the call out.
    expect(f.scans).toEqual([expect.objectContaining({ ok: false })]);
    expect(unreadFor(await unreadSmartCalls(f.db, ["s1"]), "live0")?.has("s1")).toBe(true);
    release();
    await running;
    expect(f.scans.map((s) => s.ok)).toEqual([false, true]);
    expect(unreadFor(await unreadSmartCalls(f.db, ["s1"]), "live0")?.has("s1")).toBe(false);
  });
  it("a backfill of one tracker marks the call unread for that tracker alone while it reads, then puts the row back (cross-exam round 81)", async () => {
    const f = fake({ trackers: live });
    await scanSmartTrackers("s1", f.db, { onlyTrackerId: "live0" });
    expect(f.scans.map((s) => [s.ok, s.unread_tracker_ids ?? null])).toEqual([[false, ["live0"]], [true, null]]);
  });
  it("a backfill over a row already unread for some trackers keeps them unread after it works", async () => {
    const f = fake({ trackers: live });
    f.scans.push({ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["live5"] });
    await scanSmartTrackers("s1", f.db, { onlyTrackerId: "live0" });
    const u = await unreadSmartCalls(f.db, ["s1"]);
    expect(unreadFor(u, "live0")?.has("s1")).toBe(false);
    expect(unreadFor(u, "live5")?.has("s1")).toBe(true);
    expect(unreadFor(u, "live1")?.has("s1")).toBe(false);
  });
  it("a backfill over a row unread for every tracker writes nothing and leaves it so", async () => {
    const f = fake({ trackers: live });
    f.scans.push({ id: 1, session_id: "s1", ok: false });
    await scanSmartTrackers("s1", f.db, { onlyTrackerId: "live0" });
    expect(f.scans).toHaveLength(1);
  });
});
