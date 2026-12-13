import { describe, it, expect } from "vitest";
import { coverage, pathToTarget } from "../forecast";

/** Path to target (gap C-FCST-18): the deals that would cover what is left, Commit first. */
describe("pathToTarget", () => {
  const deals = [
    { id: "w", repId: "r1", status: "won" as const, amount: 40, closedAt: "2026-10-20" },
    { id: "pipe", repId: "r1", status: "open" as const, amount: 80, closeDate: "2026-11-20" },
    { id: "com", repId: "r1", status: "open" as const, amount: 30, closeDate: "2026-12-20" },
    { id: "best", repId: "r1", status: "open" as const, amount: 25, closeDate: "2026-12-01" },
    { id: "none", repId: "r1", status: "open" as const, amount: 500, closeDate: "2026-11-25" },
    { id: "om", repId: "r1", status: "open" as const, amount: 1000, closeDate: "2026-12-01" },
    { id: "np", repId: "r1", status: "open" as const, amount: null, closeDate: "2026-12-01" },
    { id: "late", repId: "r1", status: "open" as const, amount: 900, closeDate: "2027-01-10" },
    { id: "other", repId: "r2", status: "open" as const, amount: 70, closeDate: "2026-12-01" },
  ];
  const cats = { com: "commit", best: "best_case", pipe: "pipeline", om: "omitted" };
  it("Commit first, then Best case, Pipeline, no category — taken until the gap is covered", () => {
    const p = pathToTarget(deals, cats, "2026-Q4", 150, "2026-11-15", "r1")!;
    expect(p.remaining).toBe(110);
    expect(p.deals.map((d) => d.deal.id)).toEqual(["com", "best", "pipe"]);
    expect(p.short).toBe(0);
    expect(p.outOf).toBe(4);
  });
  it("never counts Omitted, unpriced, next-quarter or another rep's deals; says how short all of them leave it", () => {
    const p = pathToTarget(deals, cats, "2026-Q4", 2000, "2026-11-15", "r1")!;
    expect(p.deals.map((d) => d.deal.id).sort()).toEqual(["best", "com", "none", "pipe"]);
    expect(p.short).toBe(1960 - 635);
    // the same deals coverage() counts
    expect(p.deals.reduce((s, d) => s + d.amount, 0)).toBe(coverage(deals, cats, "2026-Q4", 2000, "2026-11-15", "r1")!.open);
  });
  it("nothing without a target, once it is reached, or after the quarter", () => {
    expect(pathToTarget(deals, cats, "2026-Q4", null, "2026-11-15", "r1")).toBeNull();
    expect(pathToTarget(deals, cats, "2026-Q4", 40, "2026-11-15", "r1")).toBeNull();
    expect(pathToTarget(deals, cats, "2026-Q4", 150, "2027-01-02", "r1")).toBeNull();
  });
  it("a person's amount is their share of a split deal", () => {
    const split = [{ id: "s", repId: "r1", status: "open" as const, amount: 100, closeDate: "2026-12-01", split: [{ userId: "r1", pct: 50 }, { userId: "r2", pct: 50 }] }];
    const p = pathToTarget(split, {}, "2026-Q4", 200, "2026-11-15", "r2")!;
    expect(p.deals[0]?.amount).toBe(50);
  });
});

describe("scopeTarget (C-DEAL-75: one rule for both boards)", () => {
  const t = [
    { userId: "me", period: "2026-Q4", amount: 100 },
    { userId: "ana", period: "2026-Q4", amount: 50 },
    { userId: "me", period: "2026-Q4", amount: 400, team: true },
    { userId: "me", period: "2026-Q3", amount: 999 },
  ];
  it("the team target in the team view, else the sum of the people's own targets, else null", async () => {
    const { scopeTarget } = await import("../forecast");
    expect(scopeTarget(t, "me", "2026-Q4", ["me", "ana"], true)).toBe(400);
    expect(scopeTarget(t, "me", "2026-Q4", ["me", "ana"], false)).toBe(150);
    expect(scopeTarget(t, "me", "2026-Q4", ["ana"], false)).toBe(50);
    expect(scopeTarget(t, "me", "2027-Q1", ["me"], true)).toBeNull();
  });
});
