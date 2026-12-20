import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Door stats backfill (2026-12-06). Allowed: an analyzed pitch with a recording gets timed lines and door stats — and
 * NOTHING else is written (no text, no scores, no summary, no status). Refused: never analyzed, already done, no
 * speech, or lines that can't be stored safely → no write at all.
 */
const h = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  updates: [] as Array<{ table: string; patch: Record<string, unknown>; filters: Record<string, unknown> }>,
  sttText: "Hi there. Got fiber?",
  words: [] as unknown[],
  lists: {} as Record<string, unknown[]>,
  reads: [] as Array<{ table: string; filters: Record<string, unknown> }>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  failing: null as string | null,
  insertFails: false,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (k: string, v: unknown) => ((filters[k] = v), chain),
        is: (k: string, v: unknown) => ((filters[`is:${k}`] = v), chain),
        lt: (k: string, v: unknown) => ((filters[`lt:${k}`] = v), chain),
        gte: (k: string, v: unknown) => ((filters[`gte:${k}`] = v), chain),
        in: (k: string, v: unknown) => ((filters[`in:${k}`] = v), chain),
        gt: (k: string, v: unknown) => ((filters[`gt:${k}`] = v), chain),
        order: () => chain,
        // Honors the row cap and the pitch_id cursor, so a page of 200 really is the first 200.
        limit: async (n: number) => {
          h.reads.push({ table, filters });
          let rows = (h.lists[table] ?? []) as Array<Record<string, unknown>>;
          const after = filters["gt:pitch_id"] as string | undefined;
          if (after) rows = rows.filter((r) => String(r.pitch_id) > after);
          return { data: rows.slice(0, n), error: null };
        },
        insert: async (row: Record<string, unknown>) =>
          h.insertFails ? { error: { message: "insert refused" } } : (h.inserts.push({ table, row }), { error: null }),
        maybeSingle: async () => (h.failing === table ? { data: null, error: { message: "down" } } : { data: h.rows[table] ?? null, error: null }),
        update: (patch: Record<string, unknown>) => {
          const u = { table, patch, filters: {} as Record<string, unknown> };
          h.updates.push(u);
          const w = { eq: (k: string, v: unknown) => ((u.filters[k] = v), w), then: (r: (x: unknown) => void) => r({ error: null }) };
          return w;
        },
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/storage/assets", () => ({ downloadAssetBytes: async () => ({ ok: true, bytes: Buffer.from([1, 2, 3]), contentType: "audio/mp4" }) }));
vi.mock("@/lib/coach/v5/stitchSessionAudio", () => ({ startsWithNewRecordingHeader: () => true, truncateAtSecondInitSegment: () => null }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ transcribeSpeechTimed: vi.fn(async () => ({ text: h.sttText, words: h.words })) }));
vi.mock("@/lib/coach/remote/redactionSettings", () => ({ redactionForStorage: async () => ({ health: false, terms: [] }) }));
vi.mock("../analyze", () => ({
  analyzePitch: vi.fn(async () => ({ moments: { firstQuestion: 1, pitchStart: null, objections: [], closeAttempts: [], repSpeaker: "r" }, momentsNote: { rep: "named", given: 2, kept: 1, shape: "object" }, scores: { close: 1 } })),
}));

import { transcribeSpeechTimed } from "@/lib/care/voice/elevenlabs";
import { backfillPitchStats } from "../statsBackfill";

const W = (text: string, start: number, end: number, speaker: string) => ({ text, start, end, type: "word", speaker });
const pitch = { id: "p1", company_id: "co1", audio_path: "co1/doorlog/rec-12345678/recording.webm", duration_ms: 5000, door_knocks: { outcome: "sold" } };

beforeEach(() => {
  h.updates = [];
  h.sttText = "Hi there. Got fiber?";
  h.words = [W("Hi", 0, 0.3, "r"), W("there.", 0.4, 0.8, "r"), W("Got", 1, 1.2, "r"), W("fiber?", 1.3, 1.8, "r")];
  h.rows = { pitches: pitch, pitch_transcripts: { text: "Hi there. Got fiber?", lines: null }, pitch_analyses: { field_stats: null } };
  vi.mocked(transcribeSpeechTimed).mockClear();
  h.failing = null;
  h.insertFails = false;
});

describe("backfillPitchStats — a failed read (review 2026-12-14)", () => {
  it("a failed transcript read throws: no paid re-transcription, no write, and no result that would end the pitch", async () => {
    h.failing = "pitch_transcripts";
    await expect(backfillPitchStats("p1")).rejects.toThrow(/read failed/);
    expect(transcribeSpeechTimed).not.toHaveBeenCalled();
    expect(h.updates).toEqual([]);
  });
  it("a failed analysis or pitch read throws instead of skipping for good", async () => {
    h.failing = "pitch_analyses";
    await expect(backfillPitchStats("p1")).rejects.toThrow(/read failed/);
    h.failing = "pitches";
    await expect(backfillPitchStats("p1")).rejects.toThrow(/read failed/);
  });
});

describe("backfillPitchStats", () => {
  it("allowed: writes only lines and field_stats, scoped by pitch and company", async () => {
    const r = await backfillPitchStats("p1");
    expect(r).toEqual({ pitchId: "p1", done: true, reason: "lines + stats", note: { rep: "named", given: 2, kept: 1, shape: "object" } });
    expect(h.updates.map((u) => [u.table, Object.keys(u.patch)])).toEqual([
      ["pitch_transcripts", ["lines"]],
      ["pitch_analyses", ["field_stats"]],
    ]);
    for (const u of h.updates) expect(u.filters).toEqual({ pitch_id: "p1", company_id: "co1" });
    expect((h.updates[1]!.patch.field_stats as { v: number; repSpeaker: string }).repSpeaker).toBe("r");
    expect(vi.mocked(transcribeSpeechTimed).mock.calls[0]![0]).toMatchObject({ diarize: true, meter: { engine: "stt_doorlog", companyId: "co1" } });
  });

  it("refused: a pitch never analyzed is skipped with no transcription and no write", async () => {
    h.rows.pitch_analyses = null;
    expect((await backfillPitchStats("p1")).reason).toBe("never analyzed");
    expect(h.updates).toEqual([]);
    expect(transcribeSpeechTimed).not.toHaveBeenCalled();
  });

  it("refused: already backfilled → skipped, nothing spent", async () => {
    h.rows.pitch_transcripts = { text: "x", lines: [{ startMs: 0, endMs: 1, text: "x" }] };
    h.rows.pitch_analyses = { field_stats: { v: 1 } };
    expect((await backfillPitchStats("p1")).reason).toBe("already has stats");
    expect(transcribeSpeechTimed).not.toHaveBeenCalled();
  });

  it("refused: no speech in the recording → no write", async () => {
    h.sttText = "[clicking]";
    expect((await backfillPitchStats("p1")).reason).toBe("no speech");
    expect(h.updates).toEqual([]);
  });
});

import { pitchesDueForBackfill } from "../statsBackfill";
describe("pitchesDueForBackfill (never pay twice)", () => {
  const ev = (id: string, stage: string) => ({ subject: `pitch:${id}`, payload: { stage } });
  it("allowed: untried pitches, and one with a single failed attempt, are due — up to the limit", () => {
    expect(pitchesDueForBackfill(["a", "b", "c"], [ev("b", "attempt")], 5)).toEqual(["a", "b", "c"]);
    expect(pitchesDueForBackfill(["a", "b", "c"], [], 2)).toEqual(["a", "b"]);
  });
  it("refused: a pitch with any result (done or skipped), or two attempts, is never picked again", () => {
    expect(pitchesDueForBackfill(["a", "b"], [ev("a", "attempt"), ev("a", "result"), ev("b", "attempt"), ev("b", "attempt")], 5)).toEqual([]);
  });
});

describe("lines already kept", () => {
  it("reuses them: no transcription, only field_stats written", async () => {
    h.rows.pitch_transcripts = { text: "x", lines: [{ startMs: 0, endMs: 800, text: "Hi there.", speaker: "r" }, { startMs: 1000, endMs: 1800, text: "Got fiber?", speaker: "r" }] };
    expect((await backfillPitchStats("p1")).reason).toBe("stats (lines kept)");
    expect(transcribeSpeechTimed).not.toHaveBeenCalled();
    expect(h.updates.map((u) => u.table)).toEqual(["pitch_analyses"]);
  });
});

import { backfillRunInProgress } from "../statsBackfill";
describe("backfillRunInProgress (two overlapping cron runs never pay for one pitch twice)", () => {
  const now = Date.parse("2026-12-06T10:10:00Z");
  const e = (id: string, stage: string, at: string) => ({ subject: `pitch:${id}`, payload: { stage }, created_at: at });
  it("refused: a recent attempt with no result → another run is working; this one stands down", () => {
    expect(backfillRunInProgress([e("a", "attempt", "2026-12-06T10:08:00Z")], now)).toBe(true);
  });
  it("allowed: attempts that have results, or a stale attempt (a crashed run), don't block", () => {
    expect(backfillRunInProgress([e("a", "attempt", "2026-12-06T10:08:00Z"), e("a", "result", "2026-12-06T10:09:00Z")], now)).toBe(false);
    expect(backfillRunInProgress([e("b", "attempt", "2026-12-06T10:00:00Z")], now)).toBe(false);
    expect(backfillRunInProgress([], now)).toBe(false);
  });
});

describe("backfillDueStats (which pitches the sweep may take)", () => {
  beforeEach(() => {
    h.reads = [];
    h.lists = {};
  });

  it("allowed: the candidate read takes only analyses written before Phase 25 (later pitches are the worker's)", async () => {
    const { backfillDueStats, BACKFILL_BEFORE } = await import("../statsBackfill");
    expect(await backfillDueStats(2)).toBe(0);
    const cand = h.reads.find((r) => r.table === "pitch_analyses");
    expect(cand?.filters).toMatchObject({ "is:field_stats": null, "lt:created_at": BACKFILL_BEFORE });
    expect(Date.parse(BACKFILL_BEFORE)).toBeGreaterThan(Date.parse("2026-12-05T21:48:45Z")); // after the Phase 25 commit
  });

  it("refused: while another run has an open attempt, no candidate is even read", async () => {
    const { backfillDueStats, BACKFILL_EVENT_KIND } = await import("../statsBackfill");
    h.lists.events = [{ subject: "pitch:p9", payload: { stage: "attempt" }, created_at: new Date().toISOString(), kind: BACKFILL_EVENT_KIND }];
    expect(await backfillDueStats(2)).toBe(0);
    expect(h.reads.some((r) => r.table === "pitch_analyses")).toBe(false);
  });
});

describe("finished pitches never stall the sweep (review 2026-12-20)", () => {
  it("walks past a full page of finished pitches to the next one due", async () => {
    h.reads = [];
    h.inserts = [];
    h.insertFails = false;
    const { backfillDueStats, BACKFILL_EVENT_KIND } = await import("../statsBackfill");
    const done = Array.from({ length: 200 }, (_, i) => `f${String(i).padStart(3, "0")}`);
    h.lists = {
      pitch_analyses: [...done, "g001"].map((id) => ({ pitch_id: id, company_id: "co1" })),
      events: done.map((id) => ({ subject: `pitch:${id}`, payload: { stage: "result", done: false }, kind: BACKFILL_EVENT_KIND })),
    };
    h.rows = { pitches: pitch, pitch_transcripts: { text: "x", lines: [{ startMs: 0, endMs: 900, text: "Hi there.", speaker: "r" }] }, pitch_analyses: { field_stats: null } };
    await backfillDueStats(1);
    const attempt = h.inserts.find((i) => (i.row.payload as { stage?: string }).stage === "attempt");
    expect(attempt?.row.subject).toBe("pitch:g001");
  });
});

describe("the result entry says how much of the read survived (counts only)", () => {
  it("logs the note with the result, and no transcript text", async () => {
    h.reads = [];
    h.inserts = [];
    h.lists = { pitch_analyses: [{ pitch_id: "p1", company_id: "co1" }], events: [] };
    h.rows = { pitches: pitch, pitch_transcripts: { text: "x", lines: [{ startMs: 0, endMs: 900, text: "Hi there.", speaker: "r" }] }, pitch_analyses: { field_stats: null } };
    const { backfillDueStats } = await import("../statsBackfill");
    await backfillDueStats(1);
    const result = h.inserts.find((i) => (i.row.payload as { stage?: string }).stage === "result");
    expect(result?.row.payload).toMatchObject({ done: true, note: { rep: "named", given: 2, kept: 1 } });
    expect(JSON.stringify(result?.row.payload)).not.toContain("Hi there");
  });
});

describe("an attempt that cannot be recorded (review 2026-12-14)", () => {
  it("skips the paid call: an unrecorded attempt never counts toward the two-try cap", async () => {
    h.reads = [];
    h.inserts = [];
    h.insertFails = true;
    h.lists = { pitch_analyses: [{ pitch_id: "p1", company_id: "co1" }], events: [] };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { backfillDueStats } = await import("../statsBackfill");
    const { analyzePitch } = await import("../analyze");
    vi.mocked(analyzePitch).mockClear();
    expect(await backfillDueStats(1)).toBe(0);
    expect(transcribeSpeechTimed).not.toHaveBeenCalled();
    expect(analyzePitch).not.toHaveBeenCalled();
    expect(h.updates).toEqual([]);
  });
});
