import { describe, it, expect } from "vitest";
import { currentSteps, gradeQuiz, parseQuiz, parseSteps, quizSummary, type Quiz } from "../courses";

/**
 * Quiz rules (0473; Gong C-ENAB-22). Pinned: parseQuiz trims and checks what rss_valid_quiz checks plus one right
 * choice per question; gradeQuiz passes AT the mark and not below it, and refuses answers it can't grade; quizSummary
 * reports the best try and any pass; currentSteps carries a quiz's questions and never an answer.
 */
const Q: Quiz = { pass: 80, questions: Array.from({ length: 5 }, (_, i) => ({ q: `Q${i}`, choices: ["a", "b", "c"] })) };
const KEY = [0, 1, 2, 0, 1];

describe("parseQuiz", () => {
  it("trims, defaults the pass mark to 80, keeps the answers", () => {
    const r = parseQuiz({ questions: [{ q: " Why? ", choices: [" a ", "b"] }] }, [1], 1);
    expect(r).toEqual({ ok: true, quiz: { pass: 80, questions: [{ q: "Why?", choices: ["a", "b"] }] }, answers: [1] });
  });
  it.each([
    [{ pass: 49, questions: [{ q: "Q", choices: ["a", "b"] }] }, [0], /pass mark/],
    [{ pass: 100.5, questions: [{ q: "Q", choices: ["a", "b"] }] }, [0], /pass mark/],
    [{ pass: 80, questions: Array.from({ length: 21 }, () => ({ q: "Q", choices: ["a", "b"] })) }, Array(21).fill(0), /at most 20/],
    [{ pass: 80, questions: [{ q: " ", choices: ["a", "b"] }] }, [0], /needs text/],
    [{ pass: 80, questions: [{ q: "x".repeat(301), choices: ["a", "b"] }] }, [0], /needs text/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["a", "b", "c", "d", "e", "f", "g"] }] }, [0], /2 to 6/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["a", " "] }] }, [0], /each choice/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["Yes", "yes "] }] }, [0], /twice/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["a", "b"] }] }, [], /right choice/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["a", "b"] }] }, [-1], /right choice/],
    [{ pass: 80, questions: [{ q: "Q", choices: ["a", "b"] }] }, [1.5], /right choice/],
  ] as Array<[unknown, unknown, RegExp]>)("refuses %j (%#)", (quiz, answers, why) => {
    const r = parseQuiz(quiz, answers, 2);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(why);
  });
});

describe("parseSteps with a quiz", () => {
  it("keeps the quiz and its answers, drops a lesson's extras, needs no text", () => {
    const r = parseSteps([{ kind: "quiz", title: "Check", body: "", quiz: { pass: 60, questions: [{ q: "Q", choices: ["a", "b"] }] }, answers: [1], linkUrl: "https://x.example", mustWatch: true, libraryItemId: "00000000-0000-4000-8000-000000000009" }], () => "00000000-0000-4000-8000-000000000001");
    expect(r).toEqual({ ok: true, steps: [{ uid: "00000000-0000-4000-8000-000000000001", title: "Check", body: "", kind: "quiz", scenarioId: null, libraryItemId: null, linkUrl: null, mustWatch: false, quiz: { pass: 60, questions: [{ q: "Q", choices: ["a", "b"] }] }, answers: [1] }] });
  });
  it("a quiz with a bad question is refused with its place", () => {
    const r = parseSteps([{ title: "Read", body: "x" }, { kind: "quiz", title: "Check", quiz: { questions: [{ q: "Q", choices: ["a"] }] }, answers: [0] }], () => "00000000-0000-4000-8000-000000000001");
    expect(r).toEqual({ ok: false, error: "Quiz 2, question 1 needs 2 to 6 choices." });
  });
});

describe("gradeQuiz", () => {
  it("passes at the mark, not below it", () => {
    expect(gradeQuiz(Q, KEY, [0, 1, 2, 0, 2])).toEqual({ correct: 4, total: 5, passed: true, right: [true, true, true, true, false] });
    expect(gradeQuiz(Q, KEY, [0, 1, 2, 1, 2])).toMatchObject({ correct: 3, passed: false });
    expect(gradeQuiz({ ...Q, pass: 100 }, KEY, KEY)).toMatchObject({ correct: 5, passed: true });
  });
  it("refuses what it can't grade", () => {
    expect(gradeQuiz(Q, KEY, [0, 1, 2, 0])).toBeNull();
    expect(gradeQuiz(Q, KEY, [0, 1, 2, 0, 3])).toBeNull();
    expect(gradeQuiz(Q, KEY, [0, 1, 2, 0, "1"])).toBeNull();
    expect(gradeQuiz(Q, KEY, "01201")).toBeNull();
    expect(gradeQuiz(Q, [0, 1], KEY)).toBeNull();
  });
});

describe("quizSummary and currentSteps", () => {
  it("sums the tries: count, best percent, any pass", () => {
    expect(quizSummary([])).toEqual({ tries: 0, best: null, passed: false });
    expect(quizSummary([{ correct: 1, total: 3, passed: false }, { correct: 3, total: 3, passed: true }, { correct: 2, total: 3, passed: false }])).toEqual({ tries: 3, best: 100, passed: true });
  });
  it("a quiz row comes back with its questions; a lesson row carries no quiz", () => {
    const steps = currentSteps([
      { version: 1, position: 1, step_uid: "a", title: "Read", body: "x", kind: "lesson", quiz: null },
      { version: 1, position: 2, step_uid: "b", title: "Check", body: "", kind: "quiz", quiz: Q },
    ]);
    expect(steps[0]).not.toHaveProperty("quiz");
    expect(steps[1]).toMatchObject({ kind: "quiz", quiz: Q });
    expect(steps[1]).not.toHaveProperty("answers");
  });
});
