import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { readPitchRecordings, readPitchRecordingDetail } from "../readRecordings";

/**
 * 2026-11-23: a failed sub-read is a failed read, never an empty one. Before this, a failed `patterns` or missed-elements
 * read showed every recording with 0 pattern moments, and a failed grades read rendered a recording with no misses — a
 * clean-looking pitch — with no error anywhere.
 */

type Answer = { data: unknown; error: { message: string } | null; count?: number | null };

/** Each table answers once per read with what the test configured; every chain method returns the chain. */
function fakeDb(answers: Record<string, Answer>) {
  const chainFor = (table: string) => {
    const answer = answers[table] ?? { data: [], error: null };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "in", "eq", "is", "or", "order", "limit", "range"]) chain[m] = () => chain;
    chain.maybeSingle = async () => answer;
    chain.then = (res: (v: Answer) => unknown) => res(answer);
    return chain;
  };
  return { from: (t: string) => chainFor(t) } as never;
}

const PITCH = {
  id: "p1", rep_id: "rep-1", session_id: null, recorded_at: "2026-11-20T10:00:00Z", duration_s: 300, audio_url: null,
  transcript: "hello", outcome: null, base: 50, bonus: 0, violations: 0, total: 50, qualifying: true, not_qualifying_reason: null,
};
const boom = { data: null, error: { message: "boom" } };

describe("the recordings list", () => {
  it("lists normally when every read succeeds", async () => {
    const r = await readPitchRecordings({ repId: "rep-1" }, fakeDb({ pitch_scores_by_channel: { data: [PITCH], error: null, count: 1 } }));
    expect(r?.rows.map((x) => x.pitchId)).toEqual(["p1"]);
  });

  for (const table of ["patterns", "pitch_score_elements"]) {
    it(`answers null — not '0 pattern moments' — when ${table} fails to read`, async () => {
      const db = fakeDb({ pitch_scores_by_channel: { data: [PITCH], error: null, count: 1 }, [table]: boom });
      expect(await readPitchRecordings({ repId: "rep-1" }, db)).toBeNull();
    });
  }
});

describe("one recording", () => {
  for (const table of ["pitch_score_elements", "pitch_score_events", "recording_comments", "patterns"]) {
    it(`throws — not 'not found', not 'no misses' — when ${table} fails to read`, async () => {
      const db = fakeDb({ pitch_scores_by_channel: { data: PITCH, error: null }, [table]: boom });
      await expect(readPitchRecordingDetail({ pitchId: "p1" }, db)).rejects.toThrow(table === "recording_comments" ? /call comments read failed/ : /recording detail read failed/);
    });
  }

  it("throws — not 'Recording not found' — when the recording itself fails to read (review 2026-12-14)", async () => {
    await expect(readPitchRecordingDetail({ pitchId: "p1" }, fakeDb({ pitch_scores_by_channel: boom }))).rejects.toThrow(/readPitchRecordingDetail\] read failed/);
  });

  it("still answers null for a recording that is not there (or not yours)", async () => {
    const db = fakeDb({ pitch_scores_by_channel: { data: null, error: null } });
    expect(await readPitchRecordingDetail({ pitchId: "nope" }, db)).toBeNull();
  });
});

describe("the recordings list past the API's 1000-row page (review 2026-12-15)", () => {
  it("counts the pattern moments of every listed pitch, not only those in the first 1000 misses", async () => {
    const pitches = Array.from({ length: 100 }, (_, i) => ({ ...PITCH, id: `p${i}` }));
    const items = Array.from({ length: 15 }, (_, k) => `el${k}`);
    const misses = pitches.flatMap((p) => items.map((el) => ({ pitch_id: p.id, element_id: el })));
    const db = {
      from: (table: string) => {
        const chain: Record<string, unknown> = {};
        let rows: unknown[] =
          table === "pitch_scores_by_channel" ? pitches : table === "patterns" ? items.map((item_id) => ({ item_id })) : misses;
        let lo = 0;
        let hi = 999; // the API's cap on one read
        for (const m of ["select", "eq", "is", "or", "order", "limit"]) chain[m] = () => chain;
        chain.in = (col: string, vals: string[]) => {
          if (table === "pitch_score_elements" && col === "pitch_id") rows = misses.filter((r) => vals.includes(r.pitch_id));
          return chain;
        };
        chain.range = (a: number, b: number) => ((lo = a), (hi = b), chain);
        chain.then = (res: (v: unknown) => unknown) =>
          res({ data: table === "pitch_scores_by_channel" ? rows : rows.slice(lo, hi + 1), error: null, count: 100 });
        return chain;
      },
    } as never;
    const r = await readPitchRecordings({ repId: "rep-1" }, db);
    expect(r?.rows).toHaveLength(100);
    expect(r!.rows.every((x) => x.patternMoments === 15)).toBe(true);
  });
});

