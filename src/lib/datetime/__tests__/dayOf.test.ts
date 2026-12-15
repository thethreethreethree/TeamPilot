import { describe, it, expect } from "vitest";
import { dayAtOffset, dayInZone, dayStartInZone, periodStartInZone, localDayOf } from "../dayOf";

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

describe("dayStartInZone", () => {
  it("is the instant local midnight falls on", () => {
    expect(dayStartInZone("2026-12-01", "Asia/Manila")).toBe("2026-11-30T16:00:00.000Z");
    expect(dayStartInZone("2026-11-30", "America/New_York")).toBe("2026-11-30T05:00:00.000Z");
    expect(dayStartInZone("2026-12-01", null)).toBe("2026-12-01T00:00:00.000Z");
  });
  it("keeps a daylight-saving day at its own midnight", () => {
    expect(dayStartInZone("2026-03-08", "America/New_York")).toBe("2026-03-08T05:00:00.000Z"); // clocks go forward at 02:00
    expect(dayStartInZone("2026-11-01", "America/New_York")).toBe("2026-11-01T04:00:00.000Z"); // clocks go back at 02:00
  });
  it("reads an unknown zone as UTC", () => {
    expect(dayStartInZone("2026-12-01", "Not/AZone")).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("periodStartInZone", () => {
  it("starts the week on the company's Monday", () => {
    // Tuesday 10:00 in Manila.
    expect(periodStartInZone("week", new Date("2026-12-15T02:00:00Z"), "Asia/Manila")).toBe("2026-12-13T16:00:00.000Z");
    // Sunday 20:00 UTC is already Monday in Manila, still Sunday in New York.
    expect(periodStartInZone("week", new Date("2026-12-13T20:00:00Z"), "Asia/Manila")).toBe("2026-12-13T16:00:00.000Z");
    expect(periodStartInZone("week", new Date("2026-12-13T20:00:00Z"), "America/New_York")).toBe("2026-12-07T05:00:00.000Z");
  });
  it("starts the month on the company's 1st", () => {
    expect(periodStartInZone("month", new Date("2026-12-01T02:00:00Z"), "Asia/Manila")).toBe("2026-11-30T16:00:00.000Z");
    expect(periodStartInZone("month", new Date("2026-12-01T02:00:00Z"), "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
  });
});

describe("localDayOf", () => {
  it("is the browser's own calendar day, zero-padded", () => {
    expect(localDayOf(new Date(2026, 0, 5, 7, 30))).toBe("2026-01-05");
    expect(localDayOf(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });
});
