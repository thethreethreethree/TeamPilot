import { describe, it, expect } from "vitest";
import { commitPattern, MIN_QUARTERS, patternWords, QUARTERS, quarterCalls } from "../commitPattern";
import type { FDeal, Submission } from "../forecast";

/** Commit pattern (C-FCST-28): the last 4 finished quarters' Commit vs closed won; 3+ on one side and none on the other. */
const sub = (period: string, amount: number, createdAt = `${period.slice(0, 4)}-01-01T00:00:00Z`): Submission => ({ userId: "u1", period, category: "commit", amount, createdAt });
const won = (closedAt: string, amount: number): FDeal => ({ repId: "u1", status: "won", amount, closedAt });
const IN = { "2026-Q3": "2026-08-01T00:00:00Z", "2026-Q2": "2026-05-01T00:00:00Z", "2026-Q1": "2026-02-01T00:00:00Z", "2025-Q4": "2025-11-01T00:00:00Z" } as const;
const Q = "2026-Q4";

describe("quarterCalls", () => {
  it("reads the 4 quarters before the one in view; the last Commit counts; low < 85%, high > 115%, on in between", () => {
    expect([QUARTERS, MIN_QUARTERS]).toEqual([4, 3]);
    const subs = [sub("2026-Q3", 50, "2026-07-01T00:00:00Z"), sub("2026-Q3", 70, "2026-09-01T00:00:00Z"), sub("2026-Q2", 100), sub("2026-Q1", 200), sub("2026-Q4", 999)];
    const deals = [won(IN["2026-Q3"], 100), won(IN["2026-Q2"], 100), won(IN["2026-Q1"], 100)];
    expect(quarterCalls(subs, deals, "u1", Q)).toEqual([
      { period: "2026-Q3", commit: 70, won: 100, side: "low" },
      { period: "2026-Q2", commit: 100, won: 100, side: "on" },
      { period: "2026-Q1", commit: 200, won: 100, side: "high" },
    ]);
  });
  it("a Commit submitted after the quarter ended is not read: the one standing at its end is", () => {
    const subs = [sub("2026-Q3", 200, "2026-09-01T00:00:00Z"), sub("2026-Q3", 100, "2026-10-03T00:00:00Z")];
    expect(quarterCalls(subs, [won(IN["2026-Q3"], 100)], "u1", Q)).toEqual([{ period: "2026-Q3", commit: 200, won: 100, side: "high" }]);
  });
  it("a Commit with nothing closed is high; no Commit is no reading", () => {
    expect(quarterCalls([sub("2026-Q3", 10)], [], "u1", Q)).toEqual([{ period: "2026-Q3", commit: 10, won: 0, side: "high" }]);
    expect(quarterCalls([], [won(IN["2026-Q3"], 100)], "u1", Q)).toEqual([]);
  });
});

describe("commitPattern", () => {
  const c = (side: "low" | "high" | "on", period = "2026-Q3") => ({ period, commit: 1, won: 1, side });
  it("three or more on one side and none on the other is a pattern", () => {
    expect(commitPattern([c("low"), c("low"), c("on"), c("low")])).toMatchObject({ side: "low" });
    expect(commitPattern([c("high"), c("high"), c("high")])).toMatchObject({ side: "high" });
  });
  it("two quarters, or a mixed record, is not", () => {
    expect(commitPattern([c("low"), c("low")])).toBeNull();
    expect(commitPattern([c("low"), c("low"), c("low"), c("high")])).toBeNull();
  });
  it("says what the record shows, quarter by quarter, without judging why", () => {
    const w = patternWords({ side: "low", quarters: [{ period: "2026-Q3", commit: 70, won: 100, side: "low" }] }, 4);
    expect(w.label).toBe("Commit runs low");
    expect(w.detail).toBe("Closed well above the Commit in 1 of the last 4 quarters with a Commit (2026 Q3: Commit 70 vs 100 won).");
  });
});
