import { describe, it, expect, vi, afterEach } from "vitest";
import { browserTimeZone } from "../browserTimeZone";

// This device's zone, offered to a company instead of the UTC default (2026-12-24). Never throws.
afterEach(() => vi.restoreAllMocks());

describe("browserTimeZone", () => {
  it("returns the zone the browser reports", () => {
    const real = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
      () => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: "America/Chicago" }) }) as Intl.DateTimeFormat,
    );
    expect(browserTimeZone()).toBe("America/Chicago");
  });
  it("returns null when the browser reports no zone", () => {
    const real = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
      () => ({ resolvedOptions: () => ({ ...new real().resolvedOptions(), timeZone: "" }) }) as Intl.DateTimeFormat,
    );
    expect(browserTimeZone()).toBeNull();
  });
  it("returns null when Intl can't say, rather than throwing", () => {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("no Intl");
    });
    expect(browserTimeZone()).toBeNull();
  });
});
