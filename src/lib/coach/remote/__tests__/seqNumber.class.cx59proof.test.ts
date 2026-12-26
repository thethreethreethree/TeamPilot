import { describe, it, expect } from "vitest";
import { parseSmartHits, type SmartTracker, type Line } from "../smartTrackers";
import { parseSections } from "../topicSections";
import { parseTopicSpans } from "@/lib/coach/v5/topicTime";
import { parseReview } from "../revenue/playbook";

// cx59: round 58's seqNumber names the class: Number(null), Number(""), Number(false) are 0 and Number(true) is 1, and a
// cite that names no line must never land on line 0 or 1. These parsers of model output still read with bare Number().
const lines: Line[] = [
  { seq: 0, speaker: "rep", text: "Hi, thanks for taking the call." },
  { seq: 1, speaker: "customer", text: "Sure." },
  { seq: 2, speaker: "customer", text: "Budget is tight this quarter." },
];
const tracker: SmartTracker = { id: "t1", name: "Budget", examples: ["we have no budget"], side: "any" };

describe("bare Number() on model line numbers (cx59)", () => {
  it("smart trackers: a hit with no line (null) is not stored as a hit on line 0", () => {
    const hits = parseSmartHits(JSON.stringify({ hits: [{ tracker: 1, line: null, example: 1 }] }), [tracker], lines);
    expect(hits).toEqual([]);
  });
  it("smart trackers: a hit whose line is true is not read as line 1", () => {
    const hits = parseSmartHits(JSON.stringify({ hits: [{ tracker: 1, line: true, example: 1 }] }), [tracker], lines);
    expect(hits).toEqual([]);
  });
  it("smart trackers: a tracker number of true is not tracker 1", () => {
    const hits = parseSmartHits(JSON.stringify({ hits: [{ tracker: true, line: 2, example: 1 }] }), [tracker], lines);
    expect(hits).toEqual([]);
  });
  it("topic sections: a section whose end is null is not a one-line section ending at line 0", () => {
    const tl = lines.map((l, i) => ({ ...l, atMs: i * 1000 }));
    const out = parseSections(JSON.stringify({ sections: [{ label: "Intro", from: 0, to: null }, { label: "Budget", from: 1, to: 2 }] }), tl as never);
    expect(out).toBeNull();
  });
  it("topic time: a span starting at true is not line 1", () => {
    expect(parseTopicSpans([{ topic: "Budget", from: true, to: 2 }], ["Budget"], 3)).toEqual([]);
  });
  it("playbook review: an answer numbered true is not element 1's", () => {
    const calls = [{ sessionId: "s1", startedAt: "2026-12-01T00:00:00Z", lines: lines.map((l) => ({ ...l, atMs: null })) }];
    const out = parseReview(
      JSON.stringify({ elements: [{ n: true, answer: "They have budget.", cites: [{ call: "C1", seq: 2 }] }] }),
      [{ letter: "B", name: "Budget", question: "Is there budget?" }],
      calls,
    );
    expect(out?.[0]?.cites ?? []).toEqual([]);
  });
});
