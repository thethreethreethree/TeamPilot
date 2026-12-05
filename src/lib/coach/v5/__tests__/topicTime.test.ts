import { describe, it, expect } from "vitest";
import { parseTopicSpans, topicTime, LINE_CAP_MS, MAX_SPANS } from "../topicTime";

/** Time per topic (Phase 23, F10.11): ranges from the intel read → each topic's lines, share and time. */
const t = (s: number) => new Date(Date.UTC(2026, 11, 5, 10, 0, s)).toISOString();

describe("parseTopicSpans", () => {
  it("keeps ranges of the read's own topics (any case) over real lines; 1-based in, 0-based out", () => {
    expect(parseTopicSpans([{ topic: "PRICING", from: 2, to: 3 }], ["Pricing"], 5)).toEqual([{ topic: "Pricing", from: 1, to: 2 }]);
  });
  it("drops a range for an unknown topic, past the last line, backwards, or not whole numbers — never guesses", () => {
    const bad = [{ topic: "Weather", from: 1, to: 2 }, { topic: "Pricing", from: 4, to: 9 }, { topic: "Pricing", from: 3, to: 2 }, { topic: "Pricing", from: 0, to: 1 }, { topic: "Pricing", from: 1.5, to: 2 }, "x", null];
    expect(parseTopicSpans(bad, ["Pricing"], 5)).toEqual([]);
    expect(parseTopicSpans("nope", ["Pricing"], 5)).toEqual([]);
  });
  it("is bounded", () => {
    const many = Array.from({ length: 100 }, () => ({ topic: "Pricing", from: 1, to: 1 }));
    expect(parseTopicSpans(many, ["Pricing"], 5)).toHaveLength(MAX_SPANS);
  });
});

describe("topicTime", () => {
  const at = [t(0), t(10), t(40), t(50), t(70)];
  it("a line lasts until the next; a topic's lines count once; topics keep the read's order", () => {
    const out = topicTime([{ topic: "Pricing", from: 1, to: 2 }, { topic: "Pricing", from: 2, to: 2 }, { topic: "Intro", from: 0, to: 0 }], at, ["Intro", "Pricing"]);
    expect(out).toEqual([
      { topic: "Intro", lines: 1, share: 0.2, ms: 10_000 },
      { topic: "Pricing", lines: 2, share: 0.4, ms: 40_000 },
    ]);
  });
  it("the last line counts as no time; a long pause is capped", () => {
    const gap = [t(0), new Date(Date.UTC(2026, 11, 5, 10, 30, 0)).toISOString()];
    expect(topicTime([{ topic: "A", from: 0, to: 1 }], gap, ["A"])[0]!.ms).toBe(LINE_CAP_MS);
  });
  it("a topic with an untimed line has no minutes, but keeps its share", () => {
    expect(topicTime([{ topic: "A", from: 0, to: 1 }], [t(0), null, t(20)], ["A"])).toEqual([{ topic: "A", lines: 2, share: 2 / 3, ms: null }]);
  });
  it("no ranges, no lines: nothing", () => {
    expect(topicTime([], at, ["A"])).toEqual([]);
    expect(topicTime([{ topic: "A", from: 0, to: 0 }], [], ["A"])).toEqual([]);
  });
});
