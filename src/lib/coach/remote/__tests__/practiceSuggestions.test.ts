import { describe, it, expect } from "vitest";
import { suggestPractice, SUGGEST_MIN_RATE } from "../practiceSuggestions";

/** C-ENAB-44: one suggestion per rep — their weakest frequent miss that a live scenario trains and they don't have. */
const need = (elementId: string, rate: number, misses = 3, graded = 6) => ({ elementId, rate, misses, graded });
const tags = [
  { scenarioId: "sA", elementId: "close.ask" },
  { scenarioId: "sB", elementId: "close.ask" },
  { scenarioId: "sC", elementId: "intro.who" },
  { scenarioId: "sRetired", elementId: "disc.budget" },
];
const scenarios = [{ id: "sA" }, { id: "sB" }, { id: "sC" }];

describe("suggestPractice", () => {
  it("picks the weakest trained need and the first scenario the rep doesn't already have", () => {
    const out = suggestPractice({ needsByRep: new Map([["r1", [need("intro.who", 0.6), need("close.ask", 0.9)]]]), tags, scenarios, assigned: [{ repId: "r1", scenarioId: "sA" }] });
    expect(out).toEqual([{ repId: "r1", need: need("close.ask", 0.9), scenarioId: "sB" }]);
  });
  it("falls through to the next need when every scenario for the weakest is assigned or retired", () => {
    const out = suggestPractice({ needsByRep: new Map([["r1", [need("disc.budget", 1), need("close.ask", 0.8), need("intro.who", 0.7)]]]), tags, scenarios, assigned: [{ repId: "r1", scenarioId: "sA" }, { repId: "r1", scenarioId: "sB" }] });
    expect(out).toEqual([{ repId: "r1", need: need("intro.who", 0.7), scenarioId: "sC" }]);
  });
  it("refused: below the rate, untrained or no needs → no suggestion", () => {
    expect(suggestPractice({ needsByRep: new Map([["r1", [need("close.ask", SUGGEST_MIN_RATE - 0.01)]], ["r2", [need("other.item", 1)]], ["r3", []]]), tags, scenarios, assigned: [] })).toEqual([]);
    expect(suggestPractice({ needsByRep: new Map([["r1", [need("close.ask", SUGGEST_MIN_RATE)]]]), tags, scenarios, assigned: [] })).toHaveLength(1);
  });
  it("another rep's assignment doesn't block; weakest reps come first", () => {
    const out = suggestPractice({ needsByRep: new Map([["r1", [need("intro.who", 0.6)]], ["r2", [need("close.ask", 0.95)]]]), tags, scenarios, assigned: [{ repId: "r1", scenarioId: "sA" }] });
    expect(out.map((s) => [s.repId, s.scenarioId])).toEqual([["r2", "sA"], ["r1", "sC"]]);
  });
});
