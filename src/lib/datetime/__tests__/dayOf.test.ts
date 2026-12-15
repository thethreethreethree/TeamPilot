import { describe, it, expect } from "vitest";
import { dayAtOffset, dayInZone } from "../dayOf";

describe("the day a moment falls on", () => {
  it("in a timezone: 23:30 UTC is the next morning in Manila and the same evening in New York", () => {
    expect(dayInZone("2026-11-20T23:30:00Z", "Asia/Manila")).toBe("2026-11-21");
    expect(dayInZone("2026-11-20T23:30:00Z", "America/New_York")).toBe("2026-11-20");
    expect(dayInZone("2026-11-20T23:30:00Z", null)).toBe("2026-11-20");
    expect(dayInZone("2026-11-20T23:30:00Z", "Not/AZone")).toBe("2026-11-20");
  });
  it("at a browser offset (getTimezoneOffset: UTC minus local)", () => {
    expect(dayAtOffset("2026-11-20T23:30:00Z", -480)).toBe("2026-11-21");
    expect(dayAtOffset("2026-11-21T03:00:00Z", 300)).toBe("2026-11-20");
    expect(dayAtOffset("2026-11-20T23:30:00Z", 0)).toBe("2026-11-20");
  });
});
