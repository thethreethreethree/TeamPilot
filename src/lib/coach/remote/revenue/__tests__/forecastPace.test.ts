import { describe, it, expect } from "vitest";
import { attainment, pace } from "../forecast";

/** Forecast depth 13a: pace against a straight line to the target; attainment per quarter (no target → no percentage). */
describe("pace", () => {
  it("halfway through a quarter, half the target is on pace", () => {
    // 2026-Q4: Oct 1 – Dec 31, 92 days. Day 46 is Nov 15.
    const p = pace(50_000, 100_000, "2026-Q4", "2026-11-15")!;
    expect(p.days).toBe(92);
    expect(p.dayOf).toBe(46);
    expect(Math.round(p.expected)).toBe(50_000);
    expect(p.ahead).toBe(true);
    expect(pace(10_000, 100_000, "2026-Q4", "2026-11-15")!.ahead).toBe(false);
  });
  it("no target, or a quarter not begun: no pace", () => {
    expect(pace(10, null, "2026-Q4", "2026-11-15")).toBeNull();
    expect(pace(10, 100, "2027-Q1", "2026-11-15")).toBeNull();
  });
});
describe("attainment", () => {
  const deals = [
    { repId: "r1", status: "won" as const, amount: 30, closedAt: "2026-08-10" },
    { repId: "r1", status: "won" as const, amount: 50, closedAt: "2026-05-02" },
  ];
  it("won ÷ target per quarter; a quarter with no target has no percentage", () => {
    const a = attainment(deals, [{ userId: "r1", period: "2026-Q3", amount: 60 }], "r1", ["2026-Q2", "2026-Q3"]);
    expect(a).toEqual([
      { period: "2026-Q2", won: 50, target: null, pct: null },
      { period: "2026-Q3", won: 30, target: 60, pct: 50 },
    ]);
  });
});
