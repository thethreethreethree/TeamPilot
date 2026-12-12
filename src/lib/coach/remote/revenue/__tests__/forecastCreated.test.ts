import { describe, it, expect } from "vitest";
import { pipelineCreated, type FDeal } from "../forecast";

/** C-DASH-05: deals opened in the quarter, whatever became of them; a person's share; unpriced counted, not valued. */
const d = (o: Partial<FDeal>): FDeal => ({ repId: "r1", status: "open", amount: 1000, createdAt: "2026-11-02T10:00:00Z", ...o });

describe("pipelineCreated", () => {
  it("counts open, won and lost deals created in the quarter; not those created before or after", () => {
    const deals = [d({}), d({ status: "won", amount: 500 }), d({ status: "lost", amount: 200 }), d({ createdAt: "2026-09-30T23:00:00Z" }), d({ createdAt: "2027-01-01T00:00:00Z" }), d({ createdAt: null })];
    expect(pipelineCreated(deals, "2026-Q4")).toEqual({ amount: 1700, count: 3, unpriced: 0 });
  });
  it("a deal without an amount is counted, not valued", () => {
    expect(pipelineCreated([d({ amount: null }), d({})], "2026-Q4")).toEqual({ amount: 1000, count: 2, unpriced: 1 });
  });
  it("a person gets their share of a split deal; a deal they have no share in isn't theirs", () => {
    const split = d({ amount: 1000, split: [{ userId: "r1", pct: 60 }, { userId: "r2", pct: 40 }] });
    expect(pipelineCreated([split], "2026-Q4", "r2")).toEqual({ amount: 400, count: 1, unpriced: 0 });
    expect(pipelineCreated([d({ repId: "r9" })], "2026-Q4", "r2")).toEqual({ amount: 0, count: 0, unpriced: 0 });
  });
});
