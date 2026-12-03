import { describe, it, expect } from "vitest";
import { cleanExamples, parseSmartHits, smartPrompt, type Line, type SmartTracker } from "../smartTrackers";

const T: SmartTracker[] = [
  { id: "t1", name: "Locked in", examples: ["we're locked into a contract", "our deal doesn't end till June"], side: "customer" },
  { id: "t2", name: "Asks for the order", examples: ["shall we get you set up today"], side: "rep" },
];
const L: Line[] = [
  { seq: 1, speaker: "rep", text: "How's your current service?" },
  { seq: 2, speaker: "customer", text: "We signed for two years last spring, can't switch." },
  { seq: 3, speaker: "rep", text: "Want me to put the order in now?" },
];

describe("smart trackers", () => {
  it("examples: trimmed, de-duplicated, 1–10, each 5–200 characters", () => {
    expect(cleanExamples(["  we're locked in  ", "we're locked in"])).toEqual(["we're locked in"]);
    expect(() => cleanExamples([])).toThrow();
    expect(() => cleanExamples(["hi"])).toThrow();
    expect(() => cleanExamples(Array.from({ length: 11 }, (_, i) => `example number ${i}`))).toThrow();
  });
  it("the prompt lists every tracker with its side and examples, and numbered lines", () => {
    const p = smartPrompt(T, L);
    expect(p).toContain('T1 "Locked in" (side: customer)');
    expect(p).toContain("E2: our deal doesn't end till June");
    expect(p).toContain("[2] Customer: We signed for two years");
  });
  it("keeps only real lines, on the tracker's side, once each; bad JSON is null", () => {
    const raw = JSON.stringify({ hits: [
      { tracker: 1, line: 2, example: 1 },
      { tracker: 1, line: 2, example: 2 }, // same line again
      { tracker: 1, line: 3, example: 1 }, // a rep line for a customer tracker
      { tracker: 2, line: 3, example: 1 },
      { tracker: 3, line: 1 }, // no such tracker
      { tracker: 2, line: 99 }, // no such line
    ] });
    expect(parseSmartHits(raw, T, L)).toEqual([
      { trackerId: "t1", seq: 2, speaker: "customer", example: "we're locked into a contract" },
      { trackerId: "t2", seq: 3, speaker: "rep", example: "shall we get you set up today" },
    ]);
    expect(parseSmartHits("sorry", T, L)).toBeNull();
  });
});

import { smartPrompt as qPrompt, parseSmartHits as qParse, SMART_SYSTEM as QSYS } from "../smartTrackers";
/** 0426 (F11.2): a question tracker is listed as a QUESTION with its question as example 1; a hit records the question. */
describe("question trackers in the smart read", () => {
  const trackers = [
    { id: "q1", name: "Contract", examples: ["Did the customer say they're tied into a contract?"], side: "customer" as const, question: true },
    { id: "s1", name: "Later", examples: ["Call me next week"], side: "any" as const },
  ];
  const lines = [{ seq: 3, speaker: "customer" as const, text: "We signed for two years with them" }];
  it("lists it as a question, the system rules say how to answer one", () => {
    const p = qPrompt(trackers, lines);
    expect(p).toContain(`T1 "Contract" (side: customer) QUESTION\n  E1: Did the customer say they're tied into a contract?`);
    expect(p).toContain(`T2 "Later" (side: any)\n  E1: Call me next week`);
    expect(QSYS).toMatch(/marked QUESTION/);
  });
  it("a hit on a question tracker records the question as what matched", () => {
    expect(qParse(JSON.stringify({ hits: [{ tracker: 1, line: 3, example: 1 }] }), trackers, lines)).toEqual([{ trackerId: "q1", seq: 3, speaker: "customer", example: "Did the customer say they're tied into a contract?" }]);
  });
});
