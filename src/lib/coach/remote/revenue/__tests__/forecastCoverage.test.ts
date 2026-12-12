import { describe, it, expect } from "vitest";
import { coverage } from "../forecast";

/** Pipeline coverage (gap C-FCST-16): open pipeline closing in the quarter ÷ (target − closed won). */
describe("coverage", () => {
  const deals = [
    { id: "w", repId: "r1", status: "won" as const, amount: 40, closedAt: "2026-10-20" },
    { id: "a", repId: "r1", status: "open" as const, amount: 90, closeDate: "2026-11-30" },
    { id: "b", repId: "r1", status: "open" as const, amount: 30, closeDate: "2026-12-15" },
    { id: "late", repId: "r1", status: "open" as const, amount: 500, closeDate: "2027-01-10" },
    { id: "om", repId: "r1", status: "open" as const, amount: 1000, closeDate: "2026-12-01" },
    { id: "np", repId: "r1", status: "open" as const, amount: null, closeDate: "2026-12-01" },
    { id: "other", repId: "r2", status: "open" as const, amount: 70, closeDate: "2026-12-01" },
  ];
  const cats = { om: "omitted", a: "commit" };
  it("counts open deals closing this quarter, leaves out Omitted and next quarter, against what is left to the target", () => {
    const c = coverage(deals, cats, "2026-Q4", 100, "2026-11-15", "r1")!;
    expect(c.open).toBe(120);
    expect(c.remaining).toBe(60);
    expect(c.ratio).toBe(2);
    expect(c.omitted).toBe(1);
    expect(c.unpriced).toBe(1);
    expect(c.reached).toBe(false);
  });
  it("an Omitted deal would change the ratio if it were counted (the exclusion is real)", () => {
    expect(coverage(deals, {}, "2026-Q4", 100, "2026-11-15", "r1")!.ratio).toBeGreaterThan(2);
  });
  it("everyone's: all reps' deals", () => {
    expect(coverage(deals, cats, "2026-Q4", 100, "2026-11-15")!.open).toBe(190);
  });
  it("a split deal counts only the person's share", () => {
    const split = [{ id: "s", repId: "r1", status: "open" as const, amount: 100, closeDate: "2026-12-01", split: [{ userId: "r1", pct: 25 }, { userId: "r2", pct: 75 }] }];
    expect(coverage(split, {}, "2026-Q4", 50, "2026-11-15", "r1")!.open).toBe(25);
  });
  it("target met: reached, no ratio", () => {
    const c = coverage(deals, cats, "2026-Q4", 30, "2026-11-15", "r1")!;
    expect(c.reached).toBe(true);
    expect(c.ratio).toBeNull();
  });
  it("no target, or a finished quarter: nothing to cover", () => {
    expect(coverage(deals, cats, "2026-Q4", null, "2026-11-15", "r1")).toBeNull();
    expect(coverage(deals, cats, "2026-Q4", 0, "2026-11-15", "r1")).toBeNull();
    expect(coverage(deals, cats, "2026-Q4", 100, "2027-01-02", "r1")).toBeNull();
  });
});

import { warnedDeals } from "../forecast";
describe("warnedDeals (C-FCST-19)", () => {
  const deals = [
    { id: "a", repId: "r1", status: "open" as const, amount: 10, closeDate: "2026-11-30" },
    { id: "b", repId: "r1", status: "open" as const, amount: 10, closeDate: "2026-12-30" },
    { id: "c", repId: "r1", status: "open" as const, amount: 10, closeDate: "2027-01-30" },
    { id: "d", repId: "r2", status: "open" as const, amount: 10, closeDate: "2026-12-01" },
    { id: "e", repId: "r1", status: "won" as const, amount: 10, closeDate: "2026-12-01" },
  ];
  const judge = (d: { id?: string }) => (d.id === "b" ? "watch" : "at_risk") as "at_risk" | "watch" | "ok";
  it("open deals closing in the quarter, per person, split by the verdict it is given", () => {
    const w = warnedDeals(deals, "2026-Q4", judge, "r1");
    expect(w.atRisk.map((d) => d.id)).toEqual(["a"]);
    expect(w.watch.map((d) => d.id)).toEqual(["b"]);
  });
  it("everyone's, and a deal judged ok is in neither list", () => {
    const w = warnedDeals(deals, "2026-Q4", (d) => (d.id === "d" ? "ok" : judge(d)));
    expect(w.atRisk.map((d) => d.id)).toEqual(["a"]);
    expect(w.watch.map((d) => d.id)).toEqual(["b"]);
  });
});
