import { describe, it, expect } from "vitest";
import { NOT_SET, groupRollUp, latestText, valuesInUse } from "../dealGroups";

/** 0463 (C-FCST-05): a deal's region and product line, and the forecast board rolled up by either. */
const Q = "2026-Q4";
describe("latestText", () => {
  it("takes the latest text per deal for the kind asked, ignores other kinds and blank values; ties go to the larger id", () => {
    const m = latestText([
      { id: 1, prospect_id: "a", kind: "region", value: { text: "EMEA" }, created_at: "2026-11-01" },
      { id: 3, prospect_id: "a", kind: "region", value: { text: "APAC " }, created_at: "2026-11-02" },
      { id: 2, prospect_id: "a", kind: "region", value: { text: "LATAM" }, created_at: "2026-11-02" },
      { id: 4, prospect_id: "a", kind: "product_line", value: { text: "Fiber" }, created_at: "2026-11-09" },
      { id: 5, prospect_id: "b", kind: "region", value: { text: "  " }, created_at: "2026-11-09" },
      { id: 6, prospect_id: "c", kind: "forecast_category", value: { category: "commit" }, created_at: "2026-11-09" },
    ], "region");
    expect([...m]).toEqual([["a", "APAC"]]);
  });
});

describe("groupRollUp", () => {
  const deals = [
    { id: "1", repId: "r1", status: "won" as const, amount: 1000, closedAt: "2026-11-02T00:00:00Z", region: "EMEA" },
    { id: "2", repId: "r1", status: "open" as const, amount: 500, closeDate: "2026-12-01", region: "emea" },
    { id: "3", repId: "r2", status: "open" as const, amount: 300, closeDate: "2026-12-05", region: "APAC" },
    { id: "4", repId: "r2", status: "open" as const, amount: null, closeDate: "2026-12-05", region: "APAC" },
    { id: "5", repId: "r2", status: "open" as const, amount: 9000, closeDate: "2026-12-05", region: null },
    // Outside the quarter, and lost: never counted.
    { id: "6", repId: "r1", status: "open" as const, amount: 7000, closeDate: "2027-01-05", region: "EMEA" },
    { id: "7", repId: "r1", status: "lost" as const, amount: 7000, closedAt: "2026-11-05T00:00:00Z", region: "EMEA" },
  ];
  const cats = { "2": "commit", "3": "best_case", "5": "commit" };
  it("groups case-insensitively by the first spelling, biggest first, Not set last; marked Commit and Best case per group", () => {
    const rows = groupRollUp(deals, cats, Q, "region");
    expect(rows.map((r) => r.group)).toEqual(["EMEA", "APAC", NOT_SET]);
    expect(rows[0]).toMatchObject({ closedWon: 1000, wonCount: 1, openClosing: 500, openCount: 1, commit: 500, bestCase: 0 });
    expect(rows[1]).toMatchObject({ closedWon: 0, openClosing: 300, openCount: 2, unpriced: 1, bestCase: 300 });
    // Not set stays last even when it's the biggest; the groups add up to the whole board.
    expect(rows[2]).toMatchObject({ openClosing: 9000, commit: 9000 });
  });
  it("with a person, counts only their share of each deal", () => {
    const split = [{ id: "s", repId: "r1", status: "open" as const, amount: 1000, closeDate: "2026-12-01", productLine: "Fiber", split: [{ userId: "r1", pct: 60 }, { userId: "r2", pct: 40 }] }];
    expect(groupRollUp(split, {}, Q, "product_line", "r2")[0]).toMatchObject({ group: "Fiber", openClosing: 400 });
    expect(groupRollUp(split, {}, Q, "product_line", "r9")).toEqual([]);
  });
  it("nothing in the quarter is no rows", () => {
    expect(groupRollUp([], {}, Q, "region")).toEqual([]);
  });
});

describe("valuesInUse", () => {
  it("one spelling each, sorted", () => {
    expect(valuesInUse([{ region: "emea" }, { region: "EMEA" }, { region: "APAC" }, { region: null }, { productLine: "Fiber" }], "region")).toEqual(["APAC", "emea"]);
  });
});
