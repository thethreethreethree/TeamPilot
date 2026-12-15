import { describe, it, expect } from "vitest";
import { typedAmount } from "../typedAmount";

describe("typedAmount", () => {
  it("reads amounts with currency signs, spaces and thousands commas", () => {
    expect(typedAmount("12500")).toBe(12500);
    expect(typedAmount(" $12,500.50 ")).toBe(12500.5);
    expect(typedAmount("€ 1 000")).toBe(1000);
    expect(typedAmount(".5")).toBe(0.5);
    expect(typedAmount("0")).toBe(0);
  });
  it("nothing typed is empty, not zero", () => {
    expect(typedAmount("")).toBe("empty");
    expect(typedAmount("   ")).toBe("empty");
  });
  it("text that is no amount is null, never zero", () => {
    for (const t of ["abc", "1.2.3", "12k", "-50", "$", "1e5", "."]) expect(typedAmount(t)).toBeNull();
  });
});
