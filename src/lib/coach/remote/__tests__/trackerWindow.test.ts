import { describe, it, expect } from "vitest";
import { matchTracker, stageAllows, windowAllows, previewTracker } from "../trackers";
import { scopeColumns, scopeError } from "../trackerScope";
import { stagesAtCalls } from "../trackerContext";

/**
 * Tracker window and stage scope (0420; RSS Phase 16c, Gong F11.3): one window rule for keyword, smart and preview; a
 * window from the end or as a share needs the call's length; a staged tracker counts only at its stages.
 */
const MIN = 60_000;
describe("the window rule", () => {
  it("whole call; first N; last N; first/last share", () => {
    expect(windowAllows({}, null, null)).toBe(true);
    expect(windowAllows({ within_first_seconds: 120 }, 90_000, null)).toBe(true);
    expect(windowAllows({ within_first_seconds: 120 }, 150_000, 600_000)).toBe(false);
    expect(windowAllows({ within_last_seconds: 120 }, 9 * MIN, 10 * MIN)).toBe(true);
    expect(windowAllows({ within_last_seconds: 120 }, 7 * MIN, 10 * MIN)).toBe(false);
    expect(windowAllows({ window_percent: 25, window_from: "last" }, 8 * MIN, 10 * MIN)).toBe(true);
    expect(windowAllows({ window_percent: 25, window_from: "last" }, 7 * MIN, 10 * MIN)).toBe(false);
    expect(windowAllows({ window_percent: 25, window_from: "first" }, 2 * MIN, 10 * MIN)).toBe(true);
  });
  it("an untimed line, or an end/share window on a call of unknown length, can't be placed", () => {
    expect(windowAllows({ within_first_seconds: 120 }, null, 10 * MIN)).toBe(false);
    expect(windowAllows({ within_last_seconds: 120 }, 9 * MIN, null)).toBe(false);
    expect(windowAllows({ window_percent: 25, window_from: "first" }, 1 * MIN, null)).toBe(false);
  });
  it("matching: 'sign up today' in the last 25% counts there and not in the opening", () => {
    const t = { id: "t", name: "Ask", phrases: ["sign up today"], side: "rep" as const, window_percent: 25, window_from: "last" as const };
    const segs = [
      { speaker: "rep" as const, startMs: 30_000, text: "you can sign up today", seq: 1 },
      { speaker: "rep" as const, startMs: 9 * MIN, text: "shall we sign up today?", seq: 9 },
    ];
    expect(matchTracker(t, segs, 10 * MIN).map((h) => h.seq)).toEqual([9]);
  });
});

describe("deal stages", () => {
  it("counts only at its stages (stage key: case and spaces don't matter); no stage → not counted", () => {
    expect(stageAllows({ stages: null }, null)).toBe(true);
    expect(stageAllows({ stages: ["Proposal"] }, "  proposal ")).toBe(true);
    expect(stageAllows({ stages: ["Proposal"] }, "Demo")).toBe(false);
    expect(stageAllows({ stages: ["Proposal"] }, null)).toBe(false);
  });
  it("the preview skips calls not at the stages", () => {
    const calls = [
      { sessionId: "a", label: null, startedAt: "2026-11-20", segments: [{ speaker: "rep" as const, startMs: 1000, text: "price", seq: 1 }], stageAtCall: "Demo" },
      { sessionId: "b", label: null, startedAt: "2026-11-20", segments: [{ speaker: "rep" as const, startMs: 1000, text: "price", seq: 1 }], stageAtCall: "Proposal" },
    ];
    expect(previewTracker({ name: "p", phrases: ["price"], side: "any", stages: ["Proposal"] }, calls).examples.map((e) => e.sessionId)).toEqual(["b"]);
  });
  it("the stage at a call's start is the deal's latest stage event at or before it", async () => {
    const db = {
      from: (t: string) => {
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "order"]) b[m] = () => b;
        b.in = () => (t === "remote_prospect_calls" ? Promise.resolve({ data: [{ session_id: "s1", prospect_id: "d1" }], error: null }) : b);
        b.range = async (f: number) => ({
          data: f > 0 ? [] : [
            { id: 1, prospect_id: "d1", value: { status: "open", label: "Discovery" }, created_at: "2026-11-01T00:00:00Z" },
            { id: 2, prospect_id: "d1", value: { status: "open", label: "Proposal" }, created_at: "2026-11-25T00:00:00Z" },
          ],
          error: null,
        });
        return b;
      },
    };
    const m = await stagesAtCalls(db as never, "co1", [{ id: "s1", startedAt: "2026-11-20T10:00:00Z" }, { id: "s2", startedAt: "2026-11-20T10:00:00Z" }]);
    expect(m !== "failed" && [...m]).toEqual([["s1", "Discovery"], ["s2", null]]);
  });
});

describe("scope fields", () => {
  it("one window at most; a share needs both parts", () => {
    expect(scopeError({ withinFirstMinutes: 2, withinLastMinutes: 2 })).toMatch(/one window/);
    expect(scopeError({ windowPercent: 25 })).toMatch(/percent and first or last/);
    expect(scopeError({ windowPercent: 25, windowFrom: "last" })).toBeNull();
  });
  it("stored columns: minutes to seconds; stages trimmed, each once", () => {
    expect(scopeColumns({ withinLastMinutes: 1.5, stages: [" Demo ", "demo", "Proposal"] })).toEqual({
      within_first_seconds: null, within_last_seconds: 90, window_percent: null, window_from: null, stages: ["Demo", "Proposal"],
    });
  });
});

describe("a call's length on its lines' base (review 2026-12-01)", () => {
  it("an upload knows its length; a live call (no length, no end yet) uses its last timed line", async () => {
    const { callLengthMs } = await import("../trackerContext");
    expect(callLengthMs({ audio_duration_seconds: 600 }, [1000])).toBe(600_000);
    expect(callLengthMs({ audio_duration_seconds: null, started_at: "2026-11-30T10:00:00Z", ended_at: null }, [null, 30_000, 540_000])).toBe(540_000);
    expect(callLengthMs({ audio_duration_seconds: null, started_at: null, ended_at: null }, [null])).toBeNull();
  });
  it("so a live call's last-25% window places its closing lines", async () => {
    const { callLengthMs } = await import("../trackerContext");
    const segs = [
      { speaker: "rep" as const, startMs: 30_000, text: "hello", seq: 1 },
      { speaker: "rep" as const, startMs: 9 * 60_000, text: "shall we sign up today?", seq: 2 },
    ];
    const len = callLengthMs({ audio_duration_seconds: null }, segs.map((g) => g.startMs));
    expect(matchTracker({ id: "t", name: "Ask", phrases: ["sign up today"], side: "rep", window_percent: 25, window_from: "last" }, segs, len).map((h) => h.seq)).toEqual([2]);
  });
});
