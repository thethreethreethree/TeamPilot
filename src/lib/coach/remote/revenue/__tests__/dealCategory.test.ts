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
