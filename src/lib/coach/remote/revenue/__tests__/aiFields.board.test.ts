import { describe, it, expect } from "vitest";
import { aiFieldMatches, boardCell, filterChoices, FILTER_KEY, type AiField, type FieldView } from "../aiFields";
import { filterDeals, visibleColumns, type BoardDeal } from "../dealBoard";

/**
 * AI fields on the Board (0470; C-AI-09). Pinned: a cell shows a person's value, else the AI's (marked); a filter key
 * never carries a customer's words; each key matches both ways; the column shows only when the company has fields;
 * filterDeals keeps exactly the deals that match.
 */
const yes: AiField = { id: "budget", name: "Budget", question: "q", type: "yes_no" };
const size: AiField = { id: "size", name: "Size", question: "q", type: "choice", options: ["Small", "Large"] };
const pain: AiField = { id: "pain", name: "Pain", question: "q", type: "text" };
const view = (o: Partial<FieldView>): FieldView => ({ fieldId: "x", state: "empty", value: null, ai: null, validatedBy: null, at: null, ...o });

describe("boardCell", () => {
  it("a person's value over the AI's; the AI's alone is marked fromAi; validated is said", () => {
    expect(boardCell(yes, view({ state: "validated", value: { yes: false }, ai: { value: { yes: true }, cites: [] } }))).toEqual({ word: "No", key: "no", fromAi: false, validated: true });
    expect(boardCell(size, view({ state: "ai_found", ai: { value: { choice: "Large" }, cites: [] } }))).toEqual({ word: "Large", key: "c:large", fromAi: true, validated: false });
    expect(boardCell(yes, view({}))).toBeNull();
  });
  it("a text value's key is (set), never its words; long words are cut", () => {
    const c = boardCell(pain, view({ state: "noted", value: { text: "x".repeat(80) } }))!;
    expect(c.key).toBe("(set)");
    expect(c.word.length).toBe(60);
    expect(FILTER_KEY.test(c.key)).toBe(true);
    expect(FILTER_KEY.test("Orders get lost")).toBe(false);
  });
  it("aiFieldMatches: none, set, and an exact key, both ways", () => {
    const c = { word: "Yes", key: "yes", fromAi: false, validated: false };
    expect([aiFieldMatches(undefined, "(none)"), aiFieldMatches(c, "(none)")]).toEqual([true, false]);
    expect([aiFieldMatches(c, "(set)"), aiFieldMatches(undefined, "(set)")]).toEqual([true, false]);
    expect([aiFieldMatches(c, "yes"), aiFieldMatches(c, "no"), aiFieldMatches(undefined, "yes")]).toEqual([true, false, false]);
  });
  it("filterChoices per type", () => {
    expect(filterChoices(yes).map((c) => c.key)).toEqual(["(set)", "yes", "no", "(none)"]);
    expect(filterChoices(size).map((c) => c.key)).toEqual(["(set)", "c:small", "c:large", "(none)"]);
    expect(filterChoices(pain).map((c) => c.key)).toEqual(["(set)", "(none)"]);
  });
});

describe("the Board with AI fields", () => {
  const d = (id: string, cells?: BoardDeal["aiFields"]): BoardDeal => ({ id, repId: "r", name: id, status: "open", stageLabel: null, amount: 1, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01", nextTodo: null, aiFields: cells });
  const deals = [d("a", { budget: { word: "Yes", key: "yes", fromAi: false, validated: false } }), d("b", { budget: { word: "No", key: "no", fromAi: true, validated: false } }), d("c")];
  it("filterDeals keeps exactly the matching deals", () => {
    const ids = (value: string) => filterDeals(deals, { aiField: { id: "budget", value } }, "2026-12-13").map((x) => x.id);
    expect(ids("yes")).toEqual(["a"]);
    expect(ids("no")).toEqual(["b"]);
    expect(ids("(set)")).toEqual(["a", "b"]);
    expect(ids("(none)")).toEqual(["c"]);
    expect(filterDeals(deals, {}, "2026-12-13")).toHaveLength(3);
  });
  it("the AI fields column only when the company has fields, and it can be hidden", () => {
    expect(visibleColumns(undefined, false)).not.toContain("aiFields");
    expect(visibleColumns(undefined, false, true)).toContain("aiFields");
    expect(visibleColumns(["aiFields"], false, true)).not.toContain("aiFields");
  });
});
