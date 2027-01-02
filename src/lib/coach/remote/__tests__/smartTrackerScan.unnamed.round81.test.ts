import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Supervisor round 81: trackers a scan left out without asking the AI are named not read, never read-and-not-heard: a
 * staged tracker when the call's stage can't be read (with or without other trackers to read), a live tracker past the
 * cap through a race, and, when more switched-off trackers listened than one scan reads, the whole call.
 */
const ai = vi.hoisted(() => ({ calls: 0, stage: "failed" as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ smartTrackerCoach: vi.fn(async () => ((ai.calls += 1), { text: '{"hits":[]}', suppressed: false })) }));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));
vi.mock("../trackerContext", async (orig) => ({ ...(await orig<typeof import("../trackerContext")>()), stageAtCall: vi.fn(async () => ai.stage) }));
import { scanSmartTrackers } from "../smartTrackerScan";
import { unreadFor, unreadSmartCalls } from "../smartScans";

type Scan = { id: number; session_id: string; ok: boolean; unread_tracker_ids?: string[] };
function fake(trackers: Array<{ id: string; active?: boolean; deactivated_at?: string | null }>) {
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
      trackers.filter((t) => (own.active === false ? t.active === false && (!own.gt || String(t.deactivated_at ?? "") > own.gt) : own.active === true ? t.active !== false : true)).slice(0, own.limit ?? Infinity);
    b.then = (res: (v: unknown) => unknown) => res({ data: table === "keyword_trackers" ? trackersFor() : table === "tracker_hits" ? [] : table === "smart_tracker_scans" ? scans : SEGS, error: null });
    b.insert = async (rows: unknown) => {
      if (table === "smart_tracker_scans") scans.push({ id: scans.length + 1, ...(rows as Omit<Scan, "id">) });
      return { error: null };
    };
    return b;
  };
  return { db: { from } as never, scans };
}
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z", audio_started_at: null };
const SEGS = [{ speaker: "customer", text: "Our contract ends in June", seq: 3, spoken_at: "2026-11-15T10:01:05.000Z", version: 2 }];
const tr = (id: string, o: Record<string, unknown> = {}) => ({ id, name: `N-${id}`, phrases: ["locked in"], side: "customer", kind: "smart", active: true, deactivated_at: null, ...o });

beforeEach(() => {
  ai.calls = 0;
  ai.stage = "failed";
});

describe("a staged tracker when the call's stage can't be read", () => {
  it("is named not read, while the other trackers are read and keep the call", async () => {
    const { db, scans } = fake([tr("plain"), tr("staged", { stages: ["Proposal"] })]);
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(ai.calls).toBe(1);
    expect(scans.at(-1)).toMatchObject({ ok: false, unread_tracker_ids: ["staged"] });
    const u = await unreadSmartCalls(db, ["s1"]);
    expect(unreadFor(u, "staged")?.has("s1")).toBe(true);
    expect(unreadFor(u, "plain")?.has("s1")).toBe(false);
  });
  it("with no other tracker to read, still writes a row that names it (no AI read)", async () => {
    const { db, scans } = fake([tr("staged", { stages: ["Proposal"] })]);
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(ai.calls).toBe(0);
    expect(scans).toEqual([expect.objectContaining({ ok: false, unread_tracker_ids: ["staged"] })]);
  });
  it("a stage that reads and doesn't match is no miss to name: the call is read", async () => {
    ai.stage = "Discovery";
    const { db, scans } = fake([tr("plain"), tr("staged", { stages: ["Proposal"] })]);
    await scanSmartTrackers("s1", db);
    expect(scans.at(-1)).toMatchObject({ ok: true });
  });
});

describe("trackers past a read limit", () => {
  it("a live tracker past the cap (a race) is named; the capped ones are read", async () => {
    const live = Array.from({ length: 11 }, (_, i) => tr(`live${String(i).padStart(2, "0")}`));
    const { db, scans } = fake(live);
    await scanSmartTrackers("s1", db);
    expect(scans.at(-1)).toMatchObject({ ok: false, unread_tracker_ids: ["live10"] });
  });
  it("more switched-off trackers than one scan reads: the whole call is recorded not read", async () => {
    const off = Array.from({ length: 201 }, (_, i) => tr(`off${i}`, { active: false, deactivated_at: `2026-11-20T00:00:${String(i % 60).padStart(2, "0")}.000Z` }));
    const { db, scans } = fake([tr("live0"), ...off]);
    await scanSmartTrackers("s1", db);
    expect(scans.at(-1)).toMatchObject({ ok: false });
    expect(scans.at(-1)).not.toHaveProperty("unread_tracker_ids");
    expect(unreadFor(await unreadSmartCalls(db, ["s1"]), "live0")?.has("s1")).toBe(true);
  });
});
