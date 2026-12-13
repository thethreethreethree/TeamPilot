import { describe, expect, it } from "vitest";
import { HEAT_BANDS, heatBand } from "../forecast";

describe("heatBand (C-FCST-26)", () => {
  it("bands attainment at 50, 80 and 100 percent", () => {
    expect(heatBand(0)).toBe(0);
    expect(heatBand(49)).toBe(0);
    expect(heatBand(50)).toBe(1);
    expect(heatBand(79)).toBe(1);
    expect(heatBand(80)).toBe(2);
    expect(heatBand(99)).toBe(2);
    expect(heatBand(100)).toBe(3);
    expect(heatBand(240)).toBe(3);
  });
  it("leaves a quarter with no target unbanded, never a cold cell", () => {
    expect(heatBand(null)).toBeNull();
    expect(heatBand(Number.NaN)).toBeNull();
  });
  it("names every band", () => {
    expect(HEAT_BANDS).toHaveLength(4);
  });
});
