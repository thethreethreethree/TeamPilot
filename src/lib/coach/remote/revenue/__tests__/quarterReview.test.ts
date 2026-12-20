import { describe, it, expect } from "vitest";
import { change, quarterNumbers, quarterReview, WIN_RATE_MIN } from "@/lib/coach/remote/revenue/quarterReview";
import { metrics, pipelineCreated, type FDeal } from "@/lib/coach/remote/revenue/forecast";

const won = (amount: number | null, createdAt: string, closedOn: string, repId = "a", split?: FDeal["split"]): FDeal => ({ repId, status: "won", amount, createdAt, closedOn, split });
const lost = (closedOn: string, repId = "a"): FDeal => ({ repId, status: "lost", amount: 1000, createdAt: "2026-01-02", closedOn });
const open = (createdAt: string, amount: number | null = 500): FDeal => ({ repId: "a", status: "open", amount, createdAt, closeDate: "2026-12-30" });

const TODAY = "2026-11-15";

describe("quarterNumbers", () => {
  const deals: FDeal[] = [
    won(1000, "2026-10-01", "2026-10-11"), // 10 days
    won(3000, "2026-09-01", "2026-10-31"), // 60 days
    won(null, "2026-10-05", "2026-11-04"), // 30 days, unpriced
    lost("2026-10-20"),
    lost("2026-11-01"),
    open("2026-10-03"),
    won(9999, "2026-06-01", "2026-09-30"), // last quarter
  ];
  const q = quarterNumbers(deals, "2026-Q4", TODAY);

  it("takes closed won and deals won from the board's own metrics", () => {
    expect(q.closedWon).toBe(metrics(deals, "2026-Q4").closedWon);
    expect(q.wonCount).toBe(3);
    expect(q.lostCount).toBe(2);
  });
  it("gives a win rate from five closed deals, by count", () => {
    expect(3 + 2).toBe(WIN_RATE_MIN);
    expect(q.winRate).toBeCloseTo(0.6);
    expect(quarterNumbers(deals.slice(0, 4), "2026-Q4", TODAY).winRate).toBeNull();
  });
  it("averages only priced wins and takes the median cycle", () => {
    expect(q.avgWon).toBe(2000);
    expect(q.cycleDays).toBe(30);
  });
  it("counts pipeline created as pipelineCreated does and marks the running quarter", () => {
    const c = pipelineCreated(deals, "2026-Q4");
    expect([q.created, q.createdCount]).toEqual([c.amount, c.count]);
    expect(q.inProgress).toBe(true);
    expect(quarterNumbers(deals, "2026-Q3", TODAY).inProgress).toBe(false);
  });
  it("uses a person's share of a split deal", () => {
    const split = [won(1000, "2026-10-01", "2026-10-02", "a", [{ userId: "a", pct: 60 }, { userId: "b", pct: 40 }])];
    expect(quarterNumbers(split, "2026-Q4", TODAY, "b").closedWon).toBe(400);
    expect(quarterNumbers(split, "2026-Q4", TODAY, "c").wonCount).toBe(0);
  });
  it("says unknown, never zero, with nothing to read", () => {
    const e = quarterNumbers([], "2026-Q4", TODAY);
    expect([e.winRate, e.avgWon, e.cycleDays]).toEqual([null, null, null]);
  });
});

describe("quarterReview and change", () => {
  it("compares with the quarter before and the same quarter a year ago", () => {
    const r = quarterReview([won(100, "2025-10-01", "2025-10-05")], "2026-Q4", TODAY);
    expect([r.now.period, r.prev.period, r.yearAgo.period]).toEqual(["2026-Q4", "2026-Q3", "2025-Q4"]);
    expect(r.yearAgo.closedWon).toBe(100);
  });
  it("says change in percent, win rate in points, and nothing from zero", () => {
    expect(change(150, 100)).toBe(50);
    expect(change(50, 100)).toBe(-50);
    expect(change(5, 0)).toBeNull();
    expect(change(null, 100)).toBeNull();
    expect(change(0.6, 0.45, true)).toBe(15);
  });
});

describe("the company's day decides the quarter a deal was opened in (review 2026-12-20)", () => {
  it("pipeline created and the cycle use createdOn when the API gave it", () => {
    // Opened 31 March 18:00 Pacific = 1 April 01:00 UTC: a Q1 deal for the company.
    const d: FDeal = { repId: "a", status: "won", amount: 1000, createdAt: "2027-04-01T01:00:00Z", createdOn: "2027-03-31", closedOn: "2027-03-31" };
    expect(pipelineCreated([d], "2027-Q1")).toMatchObject({ count: 1, amount: 1000 });
    expect(pipelineCreated([d], "2027-Q2")).toMatchObject({ count: 0 });
    expect(pipelineCreated([{ ...d, createdOn: undefined }], "2027-Q2")).toMatchObject({ count: 1 }); // the UTC day without it
  });
});
