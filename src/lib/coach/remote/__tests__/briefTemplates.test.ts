import { describe, it, expect } from "vitest";
import { NOT_DISCUSSED, parseAnswers, parseSections, questionsBlock } from "../briefTemplates";

/** F13.2 (2026-11-26): brief templates — checked questions; answers must rest on real lines or say "not discussed". */
const lines = [
  { seq: 1, speaker: "customer", text: "Our budget is about ten thousand." },
  { seq: 2, speaker: "rep", text: "Who else signs off?" },
  { seq: 3, speaker: "customer", text: "My CFO." },
] as never;
const sections = [
  { question: "What budget did they mention?", instructions: "" },
  { question: "Who else decides?", instructions: "Name roles, not people." },
  { question: "When do they want to start?", instructions: "" },
];

describe("brief templates", () => {
  it("questions are checked", () => {
    expect(parseSections([])).toEqual({ ok: false, error: "Add at least one question." });
    expect(parseSections(Array.from({ length: 9 }, () => ({ question: "q" }))).ok).toBe(false);
    expect(parseSections([{ question: "  " }])).toEqual({ ok: false, error: "Question 1 needs to be 1–200 characters." });
    expect(parseSections([{ question: " Budget? ", instructions: " short " }])).toEqual({ ok: true, sections: [{ question: "Budget?", instructions: "short" }] });
    expect(questionsBlock(sections)).toContain("2. Who else decides?\n   Instructions: Name roles, not people.");
  });
  it("an answer stands only on lines that exist; unanswered or uncited is 'not discussed'", () => {
    const raw = JSON.stringify({ answers: [
      { n: 1, answer: "About ten thousand.", seq: [1, 99] },
      { n: 2, answer: "The CFO.", seq: [] }, // no line → not an answer
      { n: 3, answer: "Next month.", seq: [42] }, // a line that doesn't exist
    ] });
    expect(parseAnswers(raw, sections, lines)!).toEqual([
      { question: "What budget did they mention?", answer: "About ten thousand.", seqs: [1] },
      { question: "Who else decides?", answer: NOT_DISCUSSED, seqs: [] },
      { question: "When do they want to start?", answer: NOT_DISCUSSED, seqs: [] },
    ]);
    // A cut-off or empty reply is a failed read, not "not discussed" (review 2026-11-26).
    expect(parseAnswers("not json", sections, lines)).toBeNull();
    expect(parseAnswers('{"answers": [{"n": 1, "answer": "Ten', sections, lines)).toBeNull();
    expect(parseAnswers('{"answers": []}', sections, lines)).toBeNull();
  });
});

describe("tracker sections (C-AI-03)", () => {
  const T = "AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const LINES = [{ seq: 1, speaker: "customer", text: "a", atMs: 100 }, { seq: 4, speaker: "rep", text: "b", atMs: 900 }, { seq: 9, speaker: "customer", text: "c", atMs: null }];
  it("a section may name a tracker by id; anything else named is refused", async () => {
    const { parseSections, sectionTrackers } = await import("../briefTemplates");
    const ok = parseSections([{ question: "Pricing?", trackerId: T }, { question: "Budget?", trackerId: "" }]);
    expect(ok).toEqual({ ok: true, sections: [{ question: "Pricing?", instructions: "", trackerId: T.toLowerCase() }, { question: "Budget?", instructions: "" }] });
    expect(parseSections([{ question: "P?", trackerId: "x" }]).ok).toBe(false);
    expect(parseSections([{ question: "P?", trackerId: 5 }]).ok).toBe(false);
    expect(sectionTrackers([{ question: "a", instructions: "", trackerId: "t" }, { question: "b", instructions: "", trackerId: "t" }, { question: "c", instructions: "" }])).toEqual(["t"]);
  });
  it("its answer is the lines the tracker was heard on, in call order, with the phrases; none is not heard", async () => {
    const { trackerAnswer, NOT_HEARD } = await import("../briefTemplates");
    const s = { question: "Pricing?", instructions: "", trackerId: "t" };
    expect(trackerAnswer(s, [{ seq: 4, matched: "price" }, { seq: 1, matched: "cost" }, { seq: 4, matched: "price" }, { seq: 77, matched: "gone" }], LINES)).toEqual({
      question: "Pricing?", answer: "Heard on 2 lines: “price”, “cost”.", seqs: [1, 4], atMs: [100, 900],
    });
    expect(trackerAnswer(s, [], LINES)).toEqual({ question: "Pricing?", answer: NOT_HEARD, seqs: [] });
    expect(trackerAnswer(s, [{ seq: 77, matched: "gone" }], LINES).answer).toBe(NOT_HEARD);
  });
  it("shows at most 8 lines and says so", async () => {
    const { trackerAnswer } = await import("../briefTemplates");
    const many = Array.from({ length: 10 }, (_, i) => ({ seq: i + 1, speaker: "rep", text: "x", atMs: i }));
    const a = trackerAnswer({ question: "Q", instructions: "", trackerId: "t" }, many.map((l) => ({ seq: l.seq, matched: "x" })), many);
    expect(a.seqs).toHaveLength(8);
    expect(a.answer).toBe("Heard on 10 lines: “x” (the first 8 shown).");
  });
});

