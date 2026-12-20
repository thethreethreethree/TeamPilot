import { describe, it, expect } from "vitest";
import { hasAtMostFourDecimals, Money, NonNegativeMoney, PositiveMoney } from "../money";

/** The ledger's money columns are numeric(19,4): an amount the database would round is refused before it is written. */
describe("money amounts", () => {
  it("accepts up to 4 decimal places, float noise included", () => {
    for (const n of [0, 1, 12500, 12500.5, 99.99, 0.1 + 0.2, 1234.5678, -42.1]) expect(hasAtMostFourDecimals(n)).toBe(true);
  });
  it("refuses a fifth decimal, the case that left a bill neither paid nor payable", () => {
    expect(hasAtMostFourDecimals(99.99995)).toBe(false);
    expect(PositiveMoney.safeParse(99.99995).success).toBe(false);
    expect(PositiveMoney.safeParse(100).success).toBe(true);
  });
  it("keeps the sign rules and the column's size", () => {
    expect(PositiveMoney.safeParse(0).success).toBe(false);
    expect(NonNegativeMoney.safeParse(0).success).toBe(true);
    expect(NonNegativeMoney.safeParse(-0.01).success).toBe(false);
    expect(Money.safeParse(-0.01).success).toBe(true);
    expect(Money.safeParse(1e15).success).toBe(false);
    expect(Money.safeParse(Number.NaN).success).toBe(false);
    expect(Money.safeParse(Infinity).success).toBe(false);
  });
  it("says why", () => {
    const r = PositiveMoney.safeParse(1.23456);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toMatch(/4 decimal places/);
  });
});
