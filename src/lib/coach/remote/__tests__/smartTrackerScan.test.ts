import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * scanSmartTrackers / carrySmartHits (0329; founder picker "One AI read per call"). Pins: no smart tracker → no AI
 * call; meetings and door calls are skipped; ONE AI read covers every smart tracker; a hit stores the EXAMPLE (never
 * the customer's words), the line's time like a keyword hit, the transcript version; a backfill names one tracker;
 * an unreadable answer writes nothing and says so (null); a correction carries the untouched lines' hits forward
 * with no AI call.
 */
const ai = vi.hoisted(() => ({ text: "", suppressed: false, calls: [] as Array<{ userMessage: string }>, texts: [] as string[] }));
vi.mock("@/lib/claude", () => ({
  // `texts`: one answer per AI read, in order (cross-exam round 78's groups); otherwise `text` for every read.
  smartTrackerCoach: vi.fn(async (a: { userMessage: string }) => (ai.calls.push(a), { text: ai.texts.length ? ai.texts.shift()! : ai.text, suppressed: ai.suppressed })),
}));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));

import { scanSmartTrackers, carrySmartHits } from "../smartTrackerScan";

function fake(opts: { session?: Record<string, unknown> | null; trackers?: unknown[]; segs?: unknown[]; stored?: unknown[]; companyTz?: string }) {
  const inserts: unknown[] = [];
  const scans: unknown[] = []; // 0561: each full read's outcome
  const filters: Array<[string, string, unknown]> = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    // The two tracker reads (cross-exam round 77): live ones, and ones switched off after a time; each honours its own filters.
    const own: { active?: boolean; gt?: string; limit?: number } = {};
    for (const m of ["select", "order", "range"]) b[m] = () => b; // range: the paged transcript read (Phase 16c)
    b.limit = (n: number) => ((own.limit = n), b);
    b.eq = (k: string, v: unknown) => (filters.push([table, k, v]), k === "active" && (own.active = v as boolean), b);
    b.gt = (k: string, v: string) => (filters.push([table, `gt:${k}`, v]), (own.gt = v), b);
    b.maybeSingle = async () => ({ data: table === "companies" ? { timezone: opts.companyTz ?? "UTC" } : opts.session ?? null, error: null });
    const trackersFor = () =>
      ((opts.trackers ?? []) as Array<{ active?: boolean; deactivated_at?: string | null }>).filter((t) =>
        own.active === false ? t.active === false && (!own.gt || String(t.deactivated_at ?? "") > own.gt) : own.active === true ? t.active !== false : true,
      ).slice(0, own.limit ?? Infinity);
    b.then = (res: (v: unknown) => unknown) =>
      res({ data: table === "keyword_trackers" ? trackersFor() : table === "tracker_hits" ? opts.stored ?? [] : opts.segs ?? [], error: null });
    b.insert = async (rows: unknown) => ((table === "smart_tracker_scans" ? scans : inserts).push(rows), { error: null });
    return b;
  };
  return { db: { from } as never, inserts, filters, scans };
}
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z", audio_started_at: null };
const T = [
  { id: "t1", name: "Locked in", phrases: ["We're locked into a contract"], side: "customer", kind: "smart" },
  { id: "t2", name: "Asks for the sale", phrases: ["Can we get you started today"], side: "rep", kind: "smart" },
];
const SEGS = [
  { speaker: "customer", text: "Honestly our Comcast deal doesn't end till June", seq: 3, spoken_at: "2026-11-15T10:01:05.000Z", version: 2 },
  { speaker: "agent", text: "Shall I set it up for you now?", seq: 4, spoken_at: null, version: 2 },
];

beforeEach(() => {
  ai.text = "";
  ai.suppressed = false;
  ai.calls = [];
  ai.texts = [];
});

describe("scanSmartTrackers", () => {
  it("no smart tracker: no AI call", async () => {
    const { db } = fake({ session: S, trackers: [], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(ai.calls).toEqual([]);
  });

  it("a meeting is never read", async () => {
    const { db } = fake({ session: { ...S, session_kind: "meeting" }, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(ai.calls).toEqual([]);
  });

  it("one AI read for all trackers; hits store the example, the line's time and the version — and a wrong-side hit is dropped", async () => {
    ai.text = JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }, { tracker: 2, line: 4, example: 1 }, { tracker: 1, line: 4, example: 1 }, { tracker: 9, line: 3 }] });
    const { db, inserts } = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(2);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.userMessage).toContain("Locked in");
    expect(ai.calls[0]!.userMessage).toContain("Asks for the sale");
    expect(inserts[0]).toEqual([
      { tracker_id: "t1", session_id: "s1", company_id: "co1", rep_id: "rep1", seq: 3, at_ms: 65000, speaker: "customer", matched: "We're locked into a contract", transcript_version: 2 },
      { tracker_id: "t2", session_id: "s1", company_id: "co1", rep_id: "rep1", seq: 4, at_ms: null, speaker: "rep", matched: "Can we get you started today", transcript_version: 2 },
    ]);
    const stored = JSON.stringify(inserts);
    expect(stored).not.toContain("Comcast"); // never the customer's words
  });

  it("a backfill names its one tracker in the read", async () => {
    ai.text = '{"hits":[]}';
    const { db, filters } = fake({ session: S, trackers: [T[0]], segs: SEGS });
    expect(await scanSmartTrackers("s1", db, { onlyTrackerId: "t1" })).toBe(0);
    expect(filters).toContainEqual(["keyword_trackers", "id", "t1"]);
    expect(filters).toContainEqual(["keyword_trackers", "company_id", "co1"]);
  });

  it("0561: each full read records whether it worked; a backfill, a call with no tracker or no transcript records nothing", async () => {
    const PENDING = { company_id: "co1", session_id: "s1", rep_id: "rep1", ok: false };
    ai.text = '{"hits":[]}';
    let f = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", f.db)).toBe(0);
    // A "not read yet" row before the first read (supervisor round 80), then the outcome.
    expect(f.scans).toEqual([PENDING, { company_id: "co1", session_id: "s1", rep_id: "rep1", ok: true }]);
    ai.text = "not json";
    f = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", f.db)).toBeNull();
    expect(f.scans).toEqual([PENDING, { company_id: "co1", session_id: "s1", rep_id: "rep1", ok: false }]);
    ai.text = "";
    ai.suppressed = true; // §3.4 control: not read
    f = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", f.db)).toBe(0);
    expect(f.scans).toEqual([PENDING, { company_id: "co1", session_id: "s1", rep_id: "rep1", ok: false }]);
    ai.suppressed = false;
    ai.text = "not json";
    f = fake({ session: S, trackers: T, segs: SEGS });
    await scanSmartTrackers("s1", f.db, { onlyTrackerId: "t1" });
    // A failed backfill leaves the call unread for its tracker alone (cross-exam round 81), never for the others.
    expect(f.scans).toEqual([{ company_id: "co1", session_id: "s1", rep_id: "rep1", ok: false, unread_tracker_ids: ["t1"] }]);
    f = fake({ session: S, trackers: [], segs: SEGS });
    await scanSmartTrackers("s1", f.db);
    expect(f.scans).toEqual([]);
    f = fake({ session: S, trackers: T, segs: [] });
    await scanSmartTrackers("s1", f.db);
    expect(f.scans).toEqual([]);
  });

  it("an unreadable answer writes nothing and reports it couldn't run (null)", async () => {
    ai.text = "Sure! Here are the hits";
    const { db, inserts } = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBeNull();
    expect(inserts).toEqual([]);
  });

  it("a suppressed verdict from the AI gate is consumed: nothing is written (§2.2; the engine is control-exempt today)", async () => {
    ai.suppressed = true;
    const { db, inserts } = fake({ session: S, trackers: T, segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(inserts).toEqual([]);
  });
});

describe("carrySmartHits", () => {
  it("copies the previous version's smart hits to the new one, except the edited line — no AI call", async () => {
    const prev = [
      { tracker_id: "t1", company_id: "co1", rep_id: "rep1", seq: 3, at_ms: 65000, speaker: "customer", matched: "We're locked into a contract", transcript_version: 2 },
      { tracker_id: "t2", company_id: "co1", rep_id: "rep1", seq: 4, at_ms: null, speaker: "rep", matched: "Can we get you started today", transcript_version: 2 },
    ];
    let reads = 0;
    const inserts: unknown[] = [];
    const from = () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "range"]) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown) => res({ data: reads++ === 0 ? prev : [], error: null });
      b.insert = async (rows: unknown) => (inserts.push(rows), { error: null });
      return b;
    };
    await carrySmartHits("s1", 3, 4, { from } as never);
    expect(ai.calls).toEqual([]);
    expect(inserts[0]).toEqual([
      { tracker_id: "t1", session_id: "s1", company_id: "co1", rep_id: "rep1", seq: 3, at_ms: 65000, speaker: "customer", matched: "We're locked into a contract", transcript_version: 3 },
    ]);
  });
});

describe("smart trackers with a window (0335)", () => {
  it("keeps only hits in the first N seconds; an untimed line is left out", async () => {
    ai.text = JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }] });
    const windowed = [{ ...T[0], within_first_seconds: 60 }]; // line 3 is at 65 s
    const { db, inserts } = fake({ session: S, trackers: windowed, segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(inserts).toEqual([]);
    ai.text = JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }] });
    const wide = fake({ session: S, trackers: [{ ...T[0], within_first_seconds: 120 }], segs: SEGS });
    expect(await scanSmartTrackers("s1", wide.db)).toBe(1);
  });
});

describe("scanSmartTrackers — dates on the company's calendar (2026-12-06)", () => {
  it("a New York call at 22:00 on the tracker's last day is read; read as a UTC day it would be skipped", async () => {
    const late = { ...S, started_at: "2026-11-16T03:00:00.000Z" }; // 22:00 on 15 Nov in New York
    const dated = [{ ...T[0], starts_on: "2026-11-01", ends_on: "2026-11-15" }];
    await scanSmartTrackers("s1", fake({ session: late, trackers: dated, segs: SEGS, companyTz: "America/New_York" }).db);
    expect(ai.calls).toHaveLength(1);
    ai.calls = [];
    expect(await scanSmartTrackers("s1", fake({ session: late, trackers: dated, segs: SEGS, companyTz: "UTC" }).db)).toBe(0);
    expect(ai.calls).toEqual([]);
  });
});

describe("scanSmartTrackers — switched-off smart trackers (cross-exam round 76)", () => {
  it("reads the call for one switched off after it began, not one off before; never starts its agents; bounded in the query", async () => {
    const off = (id: string, at: string) => ({ ...T[0], id, active: false, deactivated_at: at });
    ai.text = JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }] });
    const a = fake({ session: S, trackers: [off("off-after", "2026-11-16T00:00:00.000Z"), off("off-before", "2026-11-15T09:00:00.000Z")], segs: SEGS });
    const firedBefore = vi.mocked((await import("../engage/agents")).fireTrackerAgents).mock.calls.length;
    expect(await scanSmartTrackers("s1", a.db)).toBe(1);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.userMessage).toContain("Locked in");
    expect((a.inserts[0] as Array<{ tracker_id: string }>)[0]!.tracker_id).toBe("off-after");
    expect(a.filters).toContainEqual(["keyword_trackers", "draft", false]);
    expect(a.filters).toContainEqual(["keyword_trackers", "active", false]);
    expect(a.filters).toContainEqual(["keyword_trackers", "gt:deactivated_at", S.started_at]);
    const agents = await import("../engage/agents");
    // A switched-off tracker's hit starts no agent: nothing live was heard, so no agent check runs (cross-exam round 79).
    expect(vi.mocked(agents.fireTrackerAgents).mock.calls.length).toBe(firedBefore);
  });
  it("a repaired old call with the live cap full and more than that switched off since it started is read for all of them (cross-exam round 77)", async () => {
    ai.calls = [];
    ai.text = '{"hits":[]}';
    const tr = (id: string, active: boolean, off: string | null) => ({ ...T[0], id, name: `N-${id}`, active, deactivated_at: off });
    const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
    const off = Array.from({ length: 11 }, (_, i) => tr(`off${String(i).padStart(2, "0")}`, false, `2026-11-${String(16 + i)}T00:00:00.000Z`));
    const { db } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    await scanSmartTrackers("s1", db);
    // In groups of ten (cross-exam round 78): every live tracker in the first read, every one read exactly once.
    expect(ai.calls).toHaveLength(3);
    for (const t of live) expect(ai.calls[0]!.userMessage).toContain(`"N-${t.id}"`);
    for (const t of [...live, ...off]) expect(ai.calls.filter((c) => c.userMessage.includes(`"N-${t.id}"`))).toHaveLength(1);
  });
  it("a group of switched-off trackers that can't be read keeps the live hits and marks the call unread (cross-exam round 78)", async () => {
    const tr = (id: string, active: boolean, off: string | null) => ({ ...T[0], id, name: `N-${id}`, active, deactivated_at: off });
    const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
    const off = Array.from({ length: 3 }, (_, i) => tr(`off${i}`, false, `2026-11-${String(16 + i)}T00:00:00.000Z`));
    ai.texts = [JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }] }), "not json"];
    const { db, inserts, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(1);
    expect(ai.calls).toHaveLength(2);
    expect(JSON.stringify(inserts)).toContain('"tracker_id":"live0"');
    // Only the unread group's trackers are named (0627): the live ones keep the call (supervisor round 80).
    expect(scans).toEqual([expect.objectContaining({ session_id: "s1", ok: false }), expect.objectContaining({ session_id: "s1", ok: false, unread_tracker_ids: ["off0", "off1", "off2"] })]);
  });
  it("the first group unreadable fails the scan, reads no further group and writes nothing (cross-exam round 78)", async () => {
    const tr = (id: string, active: boolean, off: string | null) => ({ ...T[0], id, name: `N-${id}`, active, deactivated_at: off });
    const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
    const off = Array.from({ length: 3 }, (_, i) => tr(`off${i}`, false, `2026-11-${String(16 + i)}T00:00:00.000Z`));
    ai.texts = ["not json", '{"hits":[]}'];
    const { db, inserts, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBeNull();
    expect(ai.calls).toHaveLength(1);
    expect(inserts).toEqual([]);
    expect(scans).toEqual([expect.objectContaining({ ok: false }), expect.objectContaining({ ok: false })]);
    expect(scans[1]).not.toHaveProperty("unread_tracker_ids");
  });
  it("every group read: the call is recorded read (cross-exam round 78)", async () => {
    const tr = (id: string, active: boolean, off: string | null) => ({ ...T[0], id, name: `N-${id}`, active, deactivated_at: off });
    const live = Array.from({ length: 10 }, (_, i) => tr(`live${i}`, true, null));
    const off = Array.from({ length: 3 }, (_, i) => tr(`off${i}`, false, `2026-11-${String(16 + i)}T00:00:00.000Z`));
    ai.text = '{"hits":[]}';
    const { db, scans } = fake({ session: S, trackers: [...live, ...off], segs: SEGS });
    await scanSmartTrackers("s1", db);
    expect(ai.calls).toHaveLength(2);
    expect(scans).toEqual([expect.objectContaining({ ok: false }), expect.objectContaining({ ok: true })]);
  });
  it("reads at most the live cap of live trackers (an over-cap race leaves the newest out)", async () => {
    ai.calls = [];
    ai.text = '{"hits":[]}';
    const live = Array.from({ length: 11 }, (_, i) => ({ ...T[0], id: `live${i}`, name: `N-live${i}`, active: true, deactivated_at: null }));
    const { db, filters } = fake({ session: S, trackers: live, segs: SEGS });
    await scanSmartTrackers("s1", db);
    expect(ai.calls[0]!.userMessage).toContain('"N-live9"');
    expect(ai.calls[0]!.userMessage).not.toContain('"N-live10"');
    expect(filters).toContainEqual(["keyword_trackers", "active", true]);
  });
  it("one switched off before the call began: no AI call", async () => {
    ai.calls = [];
    const { db } = fake({ session: S, trackers: [{ ...T[0], id: "off-before", active: false, deactivated_at: "2026-11-15T09:00:00.000Z" }], segs: SEGS });
    expect(await scanSmartTrackers("s1", db)).toBe(0);
    expect(ai.calls).toEqual([]);
  });
});

