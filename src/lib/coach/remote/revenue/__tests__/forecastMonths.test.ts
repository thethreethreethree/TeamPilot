import { describe, it, expect } from "vitest";
import { monthsOf, splitFromDeals, splitMatches, type FDeal } from "../forecast";

/** F22.3 (0434): a forecast's month split — the quarter's months, the add-up rule (both ways), and the form's prefill. */
describe("forecast month split", () => {
  it("a quarter's three months, in order", () => {
    expect(monthsOf("2026-Q4")).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthsOf("2027-Q1")).toEqual(["2027-01", "2027-02", "2027-03"]);
  });
  it("a split must be three numbers, none negative, adding up to the amount to the cent", () => {
    expect(splitMatches([100, 200, 300], 600)).toBe(true);
    expect(splitMatches([100.005, 200, 300], 600)).toBe(true);
    expect(splitMatches([100, 200, 299], 600)).toBe(false);
    expect(splitMatches([700, -100, 0], 600)).toBe(false);
    expect(splitMatches([300, 300], 600)).toBe(false);
    expect(splitMatches([NaN, 300, 300], 600)).toBe(false);
  });
  it("the prefill is the person's share of open deals by close month; closed, unpriced and other-quarter deals don't count", () => {
    const deals: FDeal[] = [
      { repId: "u1", status: "open", amount: 1000, closeDate: "2026-10-20" },
      { repId: "u1", status: "open", amount: 500, closeDate: "2026-12-31" },
      { repId: "u2", status: "open", amount: 800, closeDate: "2026-11-05", split: [{ userId: "u1", pct: 25 }, { userId: "u2", pct: 75 }] },
      { repId: "u1", status: "won", amount: 900, closeDate: "2026-11-01" },
      { repId: "u1", status: "open", amount: null, closeDate: "2026-11-01" },
      { repId: "u1", status: "open", amount: 700, closeDate: "2027-01-02" },
      { repId: "u2", status: "open", amount: 300, closeDate: "2026-10-01" },
    ];
    expect(splitFromDeals(deals, "2026-Q4", "u1")).toEqual([1000, 200, 500]);
  });
});
