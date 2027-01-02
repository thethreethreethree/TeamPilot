import { describe, it, expect, vi } from "vitest";
const fire = vi.hoisted(() => vi.fn(async (_db: unknown, _e: { heard: string[] }) => {}));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: fire }));
import { scanSessionTrackers } from "../trackerScan";

/**
 * scanSessionTrackers (RSS Phase 3, migration 0276). Pins: door sessions and meetings are skipped; hits carry the
 * segment's time from the session start (null when there is no wall clock), the agent mapped to 'rep', the
 * transcript version; writes are idempotent by inserting only hits not already stored (never ON CONFLICT, which
 * Postgres refuses on a table with an UPDATE rule); nothing throws.
 */
/** Filters each read asked for (review round 76: the tracker read is bounded in the query). */
const queried: Array<[string, string, unknown]> = [];
function fake(session: Record<string, unknown> | null, segs: Array<Record<string, unknown>>, trackers: unknown[], stored: unknown[] = [], companyTz = "UTC") {
  const inserts: Array<{ rows: unknown }> = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "order", "range"]) b[m] = () => b; // range: the paged transcript read (Phase 16c)
    b.eq = (k: string, v: unknown) => (queried.push([table, k, v]), b);
    b.or = (v: string) => (queried.push([table, "or", v]), b);
    if (table === "tracker_hits") b.upsert = () => { throw new Error("ON CONFLICT is refused on a rule table"); };
    b.maybeSingle = async () => ({ data: table === "companies" ? { timezone: companyTz } : session, error: null });
    b.then = (res: (v: unknown) => unknown) =>
      res({ data: table === "keyword_trackers" ? trackers : table === "tracker_hits" ? stored : segs, error: null });
    b.insert = async (rows: unknown) => (inserts.push({ rows }), { error: null });
    return b;
  };
  return { db: { from } as never, inserts };
}
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z" };
const T = [{ id: "t1", name: "Competitors", phrases: ["spectrum"], side: "any" }];

describe("scanSessionTrackers", () => {
  it("stores each hit with its offset, speaker and transcript version, idempotently", async () => {
    const { db, inserts } = fake(S, [
      { speaker: "customer", text: "We have Spectrum", seq: 3, spoken_at: "2026-11-15T10:03:12.000Z", version: 2 },
      { speaker: "agent", text: "Spectrum is fine", seq: 4, spoken_at: null, version: 2 },
    ], T);
    expect(await scanSessionTrackers("s1", db)).toBe(2);
    expect(inserts[0]!.rows).toEqual([
      { tracker_id: "t1", session_id: "s1", company_id: "co1", rep_id: "rep1", seq: 3, at_ms: 192000, speaker: "customer", matched: "spectrum", transcript_version: 2 },
      { tracker_id: "t1", session_id: "s1", company_id: "co1", rep_id: "rep1", seq: 4, at_ms: null, speaker: "rep", matched: "spectrum", transcript_version: 2 },
    ]);
  });

  it("a re-scan inserts only the hits not already stored for this version", async () => {
    const segs = [
      { speaker: "customer", text: "We have Spectrum", seq: 3, spoken_at: null, version: 2 },
      { speaker: "agent", text: "Spectrum is fine", seq: 4, spoken_at: null, version: 2 },
    ];
    const { db, inserts } = fake(S, segs, T, [{ tracker_id: "t1", seq: 3, matched: "spectrum" }]);
    // The count is the NEW hits (2026-12-15): "Checked N calls; M new mentions" said 2 here on every re-scan.
    expect(await scanSessionTrackers("s1", db)).toBe(1);
    expect((inserts[0]!.rows as Array<{ seq: number }>).map((r) => r.seq)).toEqual([4]);

    const all = fake(S, segs, T, [{ tracker_id: "t1", seq: 3, matched: "spectrum" }, { tracker_id: "t1", seq: 4, matched: "spectrum" }]);
    expect(await scanSessionTrackers("s1", all.db)).toBe(0);
    expect(all.inserts).toHaveLength(0);
  });

  it("a door session or a meeting is not scanned", async () => {
    expect(await scanSessionTrackers("s1", fake({ ...S, context: "in_person" }, [], T).db)).toBe(0);
    expect(await scanSessionTrackers("s1", fake({ ...S, session_kind: "meeting" }, [], T).db)).toBe(0);
  });

  it("never throws", async () => {
    const broken = { from: () => { throw new Error("boom"); } } as never;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await scanSessionTrackers("s1", broken)).toBeNull();
  });
});

describe("scanSessionTrackers — tracker dates (0344, F11.5)", () => {
  it("a tracker dated outside the call's start isn't matched; one inside is", async () => {
    const segs = [{ speaker: "customer", text: "We have Spectrum", seq: 3, spoken_at: null, version: 2 }];
    const later = fake(S, segs, [{ ...T[0], starts_on: "2026-12-01" }]); // the call is 15 Nov
    expect(await scanSessionTrackers("s1", later.db)).toBe(0);
    expect(later.inserts).toEqual([]);
    const ended = fake(S, segs, [{ ...T[0], ends_on: "2026-11-14" }]);
    expect(await scanSessionTrackers("s1", ended.db)).toBe(0);
    const inside = fake(S, segs, [{ ...T[0], starts_on: "2026-11-01", ends_on: "2026-11-15" }]);
    expect(await scanSessionTrackers("s1", inside.db)).toBe(1);
  });
});

describe("scanSessionTrackers — dates on the company's calendar (2026-12-06)", () => {
  it("a New York call at 22:00 on the tracker's last day counts; read as a UTC day it wouldn't", async () => {
    const late = { ...S, started_at: "2026-11-16T03:00:00.000Z" }; // 22:00 on 15 Nov in New York
    const segs = [{ speaker: "customer", text: "We have Spectrum", seq: 3, spoken_at: null, version: 2 }];
    const dated = [{ ...T[0], starts_on: "2026-11-01", ends_on: "2026-11-15" }];
    expect(await scanSessionTrackers("s1", fake(late, segs, dated, [], "America/New_York").db)).toBe(1);
    expect(await scanSessionTrackers("s1", fake(late, segs, dated, [], "UTC").db)).toBe(0);
  });
});

// Cross-exam round 75: a tracker switched off after the call started was listening when it happened, so a repaired
// transcript is matched by it too; one switched off before the call never heard it. A switched-off one starts no agent.
describe("scanSessionTrackers — switched-off trackers (0621)", () => {
  const segs = [{ speaker: "customer", text: "We have Spectrum", seq: 3, spoken_at: null, version: 2 }];
  it("matches one switched off after the call started, not one switched off before; agents only for the ones on", async () => {
    fire.mockClear();
    const after = [{ ...T[0], id: "off-after", active: false, deactivated_at: "2026-11-16T00:00:00.000Z" }];
    const before = [{ ...T[0], id: "off-before", active: false, deactivated_at: "2026-11-15T09:00:00.000Z" }];
    const unknown = [{ ...T[0], id: "off-unknown", active: false, deactivated_at: null }];
    const a = fake(S, segs, after);
    expect(await scanSessionTrackers("s1", a.db)).toBe(1);
    expect((a.inserts[0]!.rows as Array<{ tracker_id: string }>)[0]!.tracker_id).toBe("off-after");
    expect(fire.mock.calls.at(-1)![1].heard).toEqual([]);
    expect(await scanSessionTrackers("s1", fake(S, segs, before).db)).toBe(0);
    expect(await scanSessionTrackers("s1", fake(S, segs, unknown).db)).toBe(0);
    await scanSessionTrackers("s1", fake(S, segs, T).db);
    expect(fire.mock.calls.at(-1)![1].heard).toEqual(["t1"]);
  });
});

describe("scanSessionTrackers — the tracker read is bounded in the query (review round 76)", () => {
  it("asks for live trackers and those off since the call began, never drafts", async () => {
    queried.length = 0;
    await scanSessionTrackers("s1", fake(S, [], T).db);
    expect(queried).toContainEqual(["keyword_trackers", "draft", false]);
    expect(queried).toContainEqual(["keyword_trackers", "or", `active.eq.true,deactivated_at.gt."${S.started_at}"`]);
    queried.length = 0;
    await scanSessionTrackers("s1", fake({ ...S, started_at: null }, [], T).db);
    expect(queried).toContainEqual(["keyword_trackers", "or", "active.eq.true"]);
  });
});
