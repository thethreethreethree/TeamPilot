import { describe, it, expect } from "vitest";
import { parseCriteria, criteriaPromptBlock, criteriaToStore, readStoredCriteria, type Criterion } from "../rubricCriteria";

const C: Criterion[] = [
  { id: "a", label: "Opening", whatCounts: "x" },
  { id: "b", label: "Discovery", whatCounts: "y" },
];

describe("parseCriteria", () => {
  it("keeps one valid grade per known item, in the criteria's order; drops unknown ids and bad grades", () => {
    expect(parseCriteria([{ id: "b", grade: "partial", evidence: " asked once " }, { id: "a", grade: "great" }, { id: "z", grade: "hit" }, { id: "b", grade: "hit" }], C)).toEqual([
      { id: "a", label: "Opening", grade: "not_graded", evidence: "" },
      { id: "b", label: "Discovery", grade: "partial", evidence: "asked once" },
    ]);
  });
  it("a missed item carries no evidence; a reply with no list grades nothing", () => {
    expect(parseCriteria([{ id: "a", grade: "missed", evidence: "said hello" }], C)[0]).toEqual({ id: "a", label: "Opening", grade: "missed", evidence: "" });
    expect(parseCriteria(null, C).map((c) => c.grade)).toEqual(["not_graded", "not_graded"]);
  });
  it("the prompt names every item and asks for a grade each; no items, no section", () => {
    expect(criteriaPromptBlock(C)).toContain('1. id "a": Opening. What counts: x');
    expect(criteriaPromptBlock(C)).toContain('2. id "b": Discovery');
    expect(criteriaPromptBlock([])).toBe("");
  });
});

describe("stored item grades (0549)", () => {
  it("keeps the grade, never the rep's words; nothing to store is null", () => {
    expect(criteriaToStore([{ id: "a", label: "Opening", grade: "hit", evidence: "Fiber is live" }])).toEqual([{ id: "a", label: "Opening", grade: "hit" }]);
    expect(criteriaToStore([])).toBeNull();
    expect(criteriaToStore(undefined)).toBeNull();
  });
  it("reading back drops anything malformed and is null when nothing is left", () => {
    expect(readStoredCriteria([{ id: "a", label: "Opening", grade: "partial" }, { id: "b", label: "X", grade: "great" }, { id: 3, label: "Y", grade: "hit" }, null]))
      .toEqual([{ id: "a", label: "Opening", grade: "partial" }]);
    expect(readStoredCriteria("nope")).toBeNull();
    expect(readStoredCriteria([{ id: "b", label: "X", grade: "great" }])).toBeNull();
  });
});
