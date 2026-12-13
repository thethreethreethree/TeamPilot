import { describe, it, expect } from "vitest";
import { draftPrompt, parseCourseDraft, sourceParagraphs, DRAFT_MAX_LESSONS } from "../courseDraft";

/**
 * AI course builder (C-ENAB-22). Pinned: the material is numbered by paragraph; a lesson or question resting on no
 * paragraph — or on one that isn't there — is dropped and counted; quiz questions pass the quiz rules or are dropped;
 * nothing usable is null, never an empty course.
 */
const lesson = (title: string, from: unknown) => ({ title, body: `${title} body.`, from });
const q = (text: string, answer: unknown, from: unknown, choices: unknown = ["A", "B", "C"]) => ({ q: text, choices, answer, from });

describe("sourceParagraphs and draftPrompt", () => {
  it("splits on blank lines, else on lines; drops empty ones", () => {
    expect(sourceParagraphs("One.\n\n\nTwo\nstill two.\n\n  \nThree.")).toEqual(["One.", "Two\nstill two.", "Three."]);
    expect(sourceParagraphs("a\nb\r\nc")).toEqual(["a", "b", "c"]);
  });
  it("numbers the paragraphs and puts the focus first", () => {
    expect(draftPrompt("price", ["x", "y"])).toBe("Focus: price\n\nMaterial:\n[1] x\n\n[2] y");
    expect(draftPrompt(null, ["x"])).toBe("Material:\n[1] x");
  });
});

describe("parseCourseDraft", () => {
  it("keeps cited lessons and questions, ends with the quiz, counts what it dropped", () => {
    const text = JSON.stringify({
      title: " Discovery ", summary: "Open well.",
      lessons: [lesson("Open", [1]), lesson("Made up", []), lesson("Wrong para", [9]), lesson("Dig", [2, 2, 1, 7])],
      quiz: { questions: [q("First?", 1, [1]), q("Uncited?", 0, null), q("Bad answer?", 5, [1]), q("Twice?", 0, [2], ["Yes", "yes"])] },
    });
    const d = parseCourseDraft(`\`\`\`json\n${text}\n\`\`\``, 3)!;
    expect(d.title).toBe("Discovery");
    expect(d.steps.map((s) => s.kind)).toEqual(["lesson", "lesson", "quiz"]);
    expect(d.steps[1]).toEqual({ kind: "lesson", title: "Dig", body: "Dig body.", from: [1, 2] });
    expect(d.steps[2]).toEqual({ kind: "quiz", title: "Check what you learned", body: "", quiz: { pass: 80, questions: [{ q: "First?", choices: ["A", "B", "C"] }] }, answers: [1] });
    expect(d.dropped).toBe(5);
  });
  it("no question survives: lessons only", () => {
    const d = parseCourseDraft(JSON.stringify({ title: "T", lessons: [lesson("Open", [1])], quiz: { questions: [q("x", 0, [])] } }), 1)!;
    expect(d.steps.map((s) => s.kind)).toEqual(["lesson"]);
  });
  it("caps the lessons", () => {
    const d = parseCourseDraft(JSON.stringify({ title: "T", lessons: Array.from({ length: 12 }, (_, i) => lesson(`L${i}`, [1])) }), 1)!;
    expect(d.steps).toHaveLength(DRAFT_MAX_LESSONS);
    expect(d.dropped).toBe(12 - DRAFT_MAX_LESSONS);
  });
  it("nothing usable is null", () => {
    expect(parseCourseDraft("not json", 3)).toBeNull();
    expect(parseCourseDraft(JSON.stringify({ title: "T", lessons: [lesson("Made up", [])] }), 3)).toBeNull();
    expect(parseCourseDraft(JSON.stringify({ title: "T" }), 3)).toBeNull();
  });
  it("a missing title becomes a placeholder the manager will see", () => {
    expect(parseCourseDraft(JSON.stringify({ lessons: [lesson("Open", [1])] }), 1)!.title).toBe("New course");
  });
});
