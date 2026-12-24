import { describe, it, expect } from "vitest";
import { signedWholeDollars, wholeDollars } from "@/lib/format/wholeDollars";

/** The shared whole-dollar formatter: no "-$0", the same rounding Intl always used, a dash for a non-number (2026-12-24). */
const intl = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

describe("wholeDollars", () => {
  it("matches the old formatter on ordinary amounts", () => {
    for (const n of [0, 1, 12_500, 1_234_567.89, -2_500, -0.5, -1.49, 0.5, 99.5]) expect(wholeDollars(n)).toBe(intl(n));
  });

  it("under half a dollar is $0 with no minus sign", () => {
    expect(wholeDollars(-0.4)).toBe(intl(0));
    expect(wholeDollars(-0)).toBe(intl(0));
    expect(wholeDollars(-0.0001)).toBe(intl(0));
    expect(wholeDollars(-0.4)).not.toContain("-");
  });

  it("a value that is not a number is a dash, never $0 or $NaN", () => {
    expect(wholeDollars(NaN)).toBe("\u2014");
    expect(wholeDollars(Infinity)).toBe("\u2014");
    expect(wholeDollars(undefined)).toBe("\u2014");
    expect(wholeDollars(Number("abc"))).toBe("\u2014");
  });

  it("null is still $0, as Intl always printed it", () => {
    expect(wholeDollars(null)).toBe(intl(0));
  });
});

describe("signedWholeDollars", () => {
  it("names the direction of a change", () => {
    expect(signedWholeDollars(1200)).toBe(`+${intl(1200)}`);
    expect(signedWholeDollars(-300)).toBe(`\u2212${intl(300)}`);
    expect(signedWholeDollars(-0.5)).toBe(`\u2212${intl(1)}`);
  });

  it("a change rounding to $0 carries no sign", () => {
    expect(signedWholeDollars(-0.3)).toBe(intl(0));
    expect(signedWholeDollars(0.3)).toBe(intl(0));
    expect(signedWholeDollars(-0)).toBe(intl(0));
  });

  it("a non-number is a dash", () => {
    expect(signedWholeDollars(NaN)).toBe("\u2014");
  });
});
