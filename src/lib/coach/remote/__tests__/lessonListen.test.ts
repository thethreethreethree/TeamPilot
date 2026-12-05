import { describe, it, expect } from "vitest";
import { clampSeek, LISTEN_SLACK_MS, listenedThrough, listenNeedMs, listenSecondsLeft } from "../lessonListen";

/** Must-listen lessons (RSS Phase 24; 0428): the pure rules — how long to listen, when it's heard, no skipping ahead. */
const at = (msAgo: number, now: Date) => new Date(now.getTime() - msAgo).toISOString();

describe("listenNeedMs", () => {
  it("a clip is its own span; a whole call is its audio length", () => {
    expect(listenNeedMs({ clip: { startMs: 10_000, endMs: 70_000 }, audioSeconds: 900 })).toBe(60_000);
    expect(listenNeedMs({ clip: null, audioSeconds: 312.4 })).toBe(312_400);
  });
  it("unknown, too short or over 2 hours is null — never guessed", () => {
    expect(listenNeedMs({ clip: null, audioSeconds: null })).toBeNull();
    expect(listenNeedMs({ clip: { startMs: 5000, endMs: 5500 }, audioSeconds: null })).toBeNull();
    expect(listenNeedMs({ clip: null, audioSeconds: 7201 })).toBeNull();
    expect(listenNeedMs({ clip: null, audioSeconds: 7200 })).toBe(7_200_000);
  });
});

describe("listenedThrough", () => {
  const now = new Date("2026-12-05T12:00:00Z");
  it("true once a start has been open for the length (less the small slack)", () => {
    expect(listenedThrough([{ need_ms: 60_000, created_at: at(60_000 - LISTEN_SLACK_MS, now) }], now)).toBe(true);
    expect(listenedThrough([{ need_ms: 60_000, created_at: at(90_000, now) }], now)).toBe(true);
  });
  it("false before then, with no start, or with a broken time", () => {
    expect(listenedThrough([{ need_ms: 60_000, created_at: at(60_000 - LISTEN_SLACK_MS - 1, now) }], now)).toBe(false);
    expect(listenedThrough([], now)).toBe(false);
    expect(listenedThrough([{ need_ms: 60_000, created_at: "not a date" }], now)).toBe(false);
  });
  it("any one start that ran long enough counts (a restart doesn't undo it)", () => {
    expect(listenedThrough([{ need_ms: 60_000, created_at: at(120_000, now) }, { need_ms: 60_000, created_at: at(1_000, now) }], now)).toBe(true);
  });
  it("seconds left counts down to 0 and never below", () => {
    expect(listenSecondsLeft(60_000, at(0, now), now)).toBe(58);
    expect(listenSecondsLeft(60_000, at(120_000, now), now)).toBe(0);
  });
});

describe("clampSeek", () => {
  it("a jump past what was heard goes back to where hearing stopped; within a second, or backwards, is allowed", () => {
    expect(clampSeek(50, 10)).toBe(10);
    expect(clampSeek(10.8, 10)).toBeNull();
    expect(clampSeek(3, 10)).toBeNull();
  });
});
