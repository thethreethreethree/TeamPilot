import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 80 (cross-exam F4, supervisor improve 1 and 2; proofs adopted from xr80): the grouped smart read's
 * save-failure paths; the trackers a scan couldn't read named on its row (0627), so the ones it did read keep the call on
 * every rescan; and a "not read yet" row before the first read, so a scan the route cuts off leaves the call unread.
 */
const stage = vi.hoisted(() => ({ value: "failed" as string | null }));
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
vi.mock("../trackerContext", async (orig) => ({ ...(await orig<object>()), stageAtCall: vi.fn(async () => stage.value) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));
import { scanSmartTrackers } from "../smartTrackerScan";
import { unreadFor, unreadSmartCalls } from "../smartScans";

type Scan = { id: number; session_id: string; ok: boolean; unread_tracker_ids?: string[] };
function fake(opts: { trackers: unknown[]; failInsert?: (rows: Array<{ tracker_id: string }>) => boolean; failScanRead?: boolean }) {
  const inserts: unknown[] = [];
  const scans: Scan[] = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    const own: { active?: boolean; gt?: string; limit?: number; id?: string } = {};
    for (const m of ["select", "order", "range", "in"]) b[m] = () => b;
    b.limit = (n: number) => ((own.limit = n), b);
    b.eq = (k: string, v: unknown) => (k === "active" && (own.active = v as boolean), table === "keyword_trackers" && k === "id" && (own.id = String(v)), b);
    b.gt = (_k: string, v: string) => ((own.gt = v), b);
    b.maybeSingle = async () => ({ data: S, error: null });
    const trackersFor = () =>
      (opts.trackers as Array<{ id?: string; active?: boolean; deactivated_at?: string | null }>)
        .filter((t) => !own.id || t.id === own.id)
        .filter((t) => (own.active === false ? t.active === false && (!own.gt || String(t.deactivated_at ?? "") > own.gt) : own.active === true ? t.active !== false : true))
        .slice(0, own.limit ?? Infinity);
    b.then = (res: (v: unknown) => unknown) =>
      table === "smart_tracker_scans" && opts.failScanRead ? res({ data: null, error: { message: "scans down" } }) : res({ data: table === "keyword_trackers" ? trackersFor() : table === "tracker_hits" ? [] : table === "smart_tracker_scans" ? scans : SEGS, error: null });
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

beforeEach(() => {
  ai.calls = [];
  ai.answers = [];
  ai.hold = null;
});


describe("cross-exam 81: a tracker skipped because the call's stage couldn't be read", () => {
  it("is named unread for itself (like a failed group), not counted as read and silent", async () => {
    stage.value = "failed";
    const staged = { ...tr("staged1", true, null), stages: ["Demo"] };
    const f = fake({ trackers: [tr("live0", true, null), staged] });
    ai.answers = ['{"hits":[]}'];
    await scanSmartTrackers("s1", f.db);
    const u = await unreadSmartCalls(f.db, ["s1"]);
    // live0 was read: the call counts for it
    expect(unreadFor(u, "live0")?.has("s1")).toBe(false);
    // staged1 was never asked about this call: it must leave the call out, or adoption (whose own stage read may work)
    // and Not mentioned count a miss the AI never judged
    expect(unreadFor(u, "staged1")?.has("s1")).toBe(true);
  });
  it("control: stage read fine and the call at another stage -> out of scope, no unread needed", async () => {
    stage.value = "Closing";
    const staged = { ...tr("staged1", true, null), stages: ["Demo"] };
    const f = fake({ trackers: [tr("live0", true, null), staged] });
    ai.answers = ['{"hits":[]}'];
    await scanSmartTrackers("s1", f.db);
    expect(f.scans.at(-1)!.ok).toBe(true);
  });
});

describe("cross-exam 81: a new smart tracker's backfill that fails to read a call", () => {
  it("leaves that call unread for the new tracker (it was never judged), rather than read-and-silent", async () => {
    stage.value = null;
    const f = fake({ trackers: [tr("live0", true, null), tr("new1", true, null)] });
    // An earlier full scan (before new1 existed) read the call fine.
    f.scans.push({ id: 1, session_id: "s1", ok: true });
    ai.answers = ["not json at all"]; // the backfill's AI answer is unreadable
    expect(await scanSmartTrackers("s1", f.db, { onlyTrackerId: "new1" })).toBeNull();
    const u = await unreadSmartCalls(f.db, ["s1"]);
    expect(unreadFor(u, "new1")?.has("s1")).toBe(true);
  });
});


describe("cross-exam 81: the backfill's row, around the read", () => {
  it("a read of the call's newest row that fails marks the call unread for every tracker and makes no AI read", async () => {
    stage.value = null;
    const f = fake({ trackers: [tr("live0", true, null), tr("new1", true, null)], failScanRead: true });
    expect(await scanSmartTrackers("s1", f.db, { onlyTrackerId: "new1" })).toBeNull();
    expect(ai.calls).toHaveLength(0);
    expect(f.scans).toEqual([expect.objectContaining({ ok: false })]);
    expect(f.scans[0]).not.toHaveProperty("unread_tracker_ids");
  });
  it("a full scan that lands during the backfill's read stands: the backfill doesn't put the old row back over it", async () => {
    stage.value = null;
    const f = fake({ trackers: [tr("live0", true, null), tr("new1", true, null)] });
    let release!: () => void;
    ai.hold = new Promise<void>((r) => (release = r));
    const running = scanSmartTrackers("s1", f.db, { onlyTrackerId: "new1" });
    await vi.waitFor(() => expect(ai.calls).toHaveLength(1));
    f.scans.push({ id: f.scans.length + 1, session_id: "s1", ok: false, unread_tracker_ids: ["live0"] });
    release();
    await running;
    expect(f.scans).toHaveLength(2);
    const u = await unreadSmartCalls(f.db, ["s1"]);
    expect(unreadFor(u, "live0")?.has("s1")).toBe(true);
  });
  it("a backfill whose tracker's stage couldn't be read leaves the call unread for it", async () => {
    stage.value = "failed";
    const f = fake({ trackers: [tr("live0", true, null), { ...tr("new1", true, null), stages: ["Demo"] }] });
    f.scans.push({ id: 1, session_id: "s1", ok: true });
    await scanSmartTrackers("s1", f.db, { onlyTrackerId: "new1" });
    expect(ai.calls).toHaveLength(0);
    const u = await unreadSmartCalls(f.db, ["s1"]);
    expect(unreadFor(u, "new1")?.has("s1")).toBe(true);
    expect(unreadFor(u, "live0")?.has("s1")).toBe(false);
  });
});
