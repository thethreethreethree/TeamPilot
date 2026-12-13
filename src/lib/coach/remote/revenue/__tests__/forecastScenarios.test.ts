import { describe, it, expect } from "vitest";
import { pct, scenarioBuckets, scenarios } from "../forecastScenarios";
import type { FDeal } from "../forecast";

const Q = "2026-Q4";
const d = (id: string, amount: number | null, over: Partial<FDeal> = {}): FDeal => ({ id, repId: "r1", status: "open", amount, closeDate: "2026-11-20", ...over });
const deals: FDeal[] = [
  d("c1", 1000),
  d("c2", null),
  d("b1", 2000),
  d("p1", 4000),
  d("n1", 800),
  d("o1", 9999),
  d("late", 5000, { closeDate: "2027-01-10" }),
  d("w1", 3000, { status: "won", closedAt: "2026-10-05T00:00:00Z", closeDate: "2026-10-05" }),
  d("l1", 3000, { status: "lost", closedAt: "2026-10-05T00:00:00Z" }),
  d("other", 700, { repId: "r2", id: "other" }),
];
const cats = { c1: "commit", c2: "commit", b1: "best_case", p1: "pipeline", o1: "omitted", late: "commit", other: "commit" };

describe("forecast scenarios (C-FCST-12)", () => {
  it("open deals closing this quarter by category; Omitted, later quarters and closed deals left out; unpriced counted", () => {
    const s = scenarioBuckets(deals, cats, Q, "r1");
    expect(s.won).toBe(3000);
    expect(s.buckets.commit).toEqual({ amount: 1000, count: 2, unpriced: 1 });
    expect(s.buckets.best_case.amount).toBe(2000);
    expect(s.buckets.pipeline.amount).toBe(4000);
    expect(s.buckets.none).toEqual({ amount: 800, count: 1, unpriced: 0 });
  });
  it("everyone when no person is named", () => {
    expect(scenarioBuckets(deals, cats, Q).buckets.commit.amount).toBe(1700);
  });
  it("Low is won plus Commit, High adds Best case, What if applies the typed percent", () => {
    const s = scenarioBuckets(deals, cats, Q, "r1");
    expect(scenarios(s, { commit: 100, best_case: 0, pipeline: 0, none: 0 })).toEqual({ low: 4000, high: 6000, whatIf: 4000 });
    expect(scenarios(s, { commit: 50, best_case: 80, pipeline: 25, none: 0 }).whatIf).toBe(3000 + 500 + 1600 + 1000);
  });
  it("a percent outside 0..100 or unreadable is clamped, never a negative or inflated forecast", () => {
    expect([pct(-5), pct(140), pct("x"), pct("35")]).toEqual([0, 100, 0, 35]);
    const s = scenarioBuckets(deals, cats, Q, "r1");
    expect(scenarios(s, { commit: 500, best_case: -50, pipeline: 0, none: 0 }).whatIf).toBe(4000);
  });
});
