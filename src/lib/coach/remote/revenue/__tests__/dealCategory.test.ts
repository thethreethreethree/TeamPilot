import { describe, it, expect } from "vitest";
import { categoryValue, latestCategories } from "../dealCategory";
import { fieldChanges } from "../fieldHistory";
import { categoryTotal } from "../forecast";

/** Forecast categories (0412; F22.6): fixed lists only; the latest per deal wins; a move shows with its reason; deals marked Commit add up by share. */
describe("deal forecast categories", () => {
  it("only the fixed lists, and nothing else in the value", () => {
    expect(categoryValue({ category: "commit", reason: "budget_approved" })).toEqual({ category: "commit", reason: "budget_approved" });
    expect(categoryValue({ category: "commit", reason: "the CFO said yes" })).toBeNull();
    expect(categoryValue({ category: "maybe", reason: "other" })).toBeNull();
  });
  it("the latest per deal wins", () => {
    const m = latestCategories([
      { prospect_id: "d1", value: { category: "pipeline", reason: "other" }, created_at: "2026-11-01" },
      { prospect_id: "d1", value: { category: "commit", reason: "budget_approved" }, created_at: "2026-11-20" },
    ]);
    expect(m.get("d1")?.category).toBe("commit");
  });
  it("two at the same moment: the later-written one wins, whatever the input order", () => {
    const at = "2026-11-20T10:00:00Z";
    const m = latestCategories([
      { id: 9, prospect_id: "d1", value: { category: "commit", reason: "budget_approved" }, created_at: at },
      { id: 3, prospect_id: "d1", value: { category: "pipeline", reason: "other" }, created_at: at },
    ]);
    expect(m.get("d1")).toEqual({ category: "commit", reason: "budget_approved", at });
  });
  it("a move shows in the field history with its reason", () => {
    const fmt = { money: (n: number) => `$${n}`, date: (s: string) => s };
    const ch = fieldChanges(
      [
        { kind: "forecast_category", value: { category: "commit", reason: "budget_approved" }, actor_id: "u1", created_at: "2026-11-20" },
        { kind: "forecast_category", value: { category: "best_case", reason: "decision_maker_engaged" }, actor_id: "u1", created_at: "2026-11-10" },
      ],
      new Map([["u1", "Rae"]]),
      fmt,
    );
    expect(ch[0]).toMatchObject({ field: "Forecast category", from: "Best case (The decision maker is engaged)", to: "Commit (Budget approved)", who: "Rae" });
  });
  it("deals marked Commit, closing in the quarter, by the person's share", () => {
    const deals = [
      { id: "d1", repId: "r1", status: "open" as const, amount: 100, closeDate: "2026-11-20" },
      { id: "d2", repId: "r1", status: "open" as const, amount: 50, closeDate: "2027-02-01" },
      { id: "d3", repId: "r1", status: "open" as const, amount: 30, closeDate: "2026-12-01" },
    ];
    expect(categoryTotal(deals, { d1: "commit", d2: "commit", d3: "best_case" }, "2026-Q4", "r1", "commit")).toEqual({ amount: 100, count: 1 });
  });
});

import { categoryValue as cv, parseCategoryList, shownCategory, DEFAULT_CATEGORY_LIST } from "../dealCategory";
describe("company category lists (0462, C-FCST-06)", () => {
  const list = [
    { id: "commit", name: "Commit", maps_to: "commit" },
    { id: "must_win", name: "Must win", maps_to: "commit" },
    { id: "most_likely", name: "Most likely", maps_to: "best_case" },
    { id: "pipeline", name: "Upside", maps_to: "pipeline" },
  ];
  it("a valid list parses; the database's rules refuse the same lists (ids and names once, base ids keep their base)", () => {
    expect(parseCategoryList(list)).toHaveLength(4);
    expect(parseCategoryList([])).toBeNull();
    expect(parseCategoryList([{ id: "commit", name: "Commit", maps_to: "best_case" }])).toBeNull();
    expect(parseCategoryList([{ id: "a", name: "X", maps_to: "commit" }, { id: "b", name: "x ", maps_to: "pipeline" }])).toBeNull();
    expect(parseCategoryList([{ id: "a", name: "X", maps_to: "commit" }, { id: "a", name: "Y", maps_to: "commit" }])).toBeNull();
    expect(parseCategoryList([{ id: "Bad Id", name: "X", maps_to: "commit" }])).toBeNull();
    expect(parseCategoryList([{ id: "a", name: "X", maps_to: "commit", extra: 1 }])).toBeNull();
    expect(parseCategoryList(Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, maps_to: "pipeline" })))).toBeNull();
  });
  it("a category event may carry a label in the id shape; anything else is refused", () => {
    expect(cv({ category: "commit", reason: "other", label: "must_win" })).toEqual({ category: "commit", reason: "other", label: "must_win" });
    expect(cv({ category: "commit", reason: "other", label: "Must Win" })).toBeNull();
    expect(cv({ category: "commit", reason: "other" })).toEqual({ category: "commit", reason: "other" });
  });
  it("a deal shows its picked entry; a label gone from the list (or moved to another base) shows the base's entry; no list, the base", () => {
    const l = parseCategoryList(list)!;
    expect(shownCategory(l, { category: "commit", label: "must_win" })).toEqual({ id: "must_win", name: "Must win", base: "commit" });
    expect(shownCategory(l, { category: "commit", label: "gone" })).toEqual({ id: "commit", name: "Commit", base: "commit" });
    expect(shownCategory(l, { category: "best_case", label: "must_win" })!.name).toBe("Best case");
    expect(shownCategory(l, { category: "pipeline" })!.name).toBe("Upside");
    expect(shownCategory(DEFAULT_CATEGORY_LIST, { category: "omitted" })!.name).toBe("Omitted");
    expect(shownCategory(l, null)).toBeNull();
  });
});
