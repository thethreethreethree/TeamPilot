import { describe, it, expect } from "vitest";
import { CLIP_MAX_MS, clipFilename, ffmpegArgs, overlapsTrim, parseClipRange } from "../clipDownload";

/** Clip download rules (Gong F9.13): a valid range, bounded; refused over any active trim; exact cut arguments. */
describe("parseClipRange", () => {
  it("accepts a whole-millisecond range of 1 s to 10 min", () => {
    expect(parseClipRange("5000", "12500", null)).toEqual({ startMs: 5000, endMs: 12500 });
    expect(parseClipRange("0", String(CLIP_MAX_MS), 10 * CLIP_MAX_MS)).toEqual({ startMs: 0, endMs: CLIP_MAX_MS });
  });
  it.each([
    [null, "1000"], ["0", null], ["", "1000"], ["a", "2000"], ["1.5", "3000"], ["-1", "2000"],
    ["0", "999"], ["0", String(CLIP_MAX_MS + 1)], ["5000", "4000"],
  ])("refuses start=%s end=%s with a sentence", (s, e) => {
    expect(parseClipRange(s, e, null)).toHaveProperty("error");
  });
  it("refuses a clip starting after a known end of call", () => {
    expect(parseClipRange("60000", "62000", 60_000)).toHaveProperty("error");
    expect(parseClipRange("59000", "62000", 60_000)).toEqual({ startMs: 59000, endMs: 62000 });
  });
});

describe("overlapsTrim", () => {
  const t = [{ start_ms: 10_000, end_ms: 20_000 }];
  it("refuses any overlap, inside or across an edge", () => {
    expect(overlapsTrim({ startMs: 12_000, endMs: 15_000 }, t)).toBe(true);
    expect(overlapsTrim({ startMs: 5_000, endMs: 10_001 }, t)).toBe(true);
    expect(overlapsTrim({ startMs: 19_999, endMs: 25_000 }, t)).toBe(true);
    expect(overlapsTrim({ startMs: 0, endMs: 30_000 }, t)).toBe(true);
  });
  it("allows a clip clear of every trim, touching an edge included", () => {
    expect(overlapsTrim({ startMs: 0, endMs: 10_000 }, t)).toBe(false);
    expect(overlapsTrim({ startMs: 20_000, endMs: 25_000 }, t)).toBe(false);
    expect(overlapsTrim({ startMs: 0, endMs: 5_000 }, [])).toBe(false);
  });
});

describe("ffmpegArgs and the file name", () => {
  it("seeks the input, takes the clip's length, writes mono MP3 to stdout", () => {
    const a = ffmpegArgs("https://x/y.webm?token=t", { startMs: 65_250, endMs: 70_000 });
    expect(a.slice(a.indexOf("-ss"), a.indexOf("-ss") + 4)).toEqual(["-ss", "65.250", "-i", "https://x/y.webm?token=t"]);
    expect(a[a.indexOf("-t") + 1]).toBe("4.750");
    expect(a.at(-1)).toBe("pipe:1");
    expect(a).toContain("libmp3lame");
  });
  it("names the clip by call, day and range", () => {
    expect(clipFilename("Acme", "2026-12-01", { startMs: 185_000, endMs: 250_400 })).toBe("Acme-2026-12-01-clip-3m05s-4m10s.mp3");
  });
});
