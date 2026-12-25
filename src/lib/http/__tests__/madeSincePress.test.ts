import { describe, it, expect } from "vitest";
import { madeSincePress, CLOCK_SKEW_MS } from "../madeSincePress";

describe("madeSincePress (sweep 2026-12-25)", () => {
  const pressed = Date.parse("2026-12-25T10:00:00Z");
  it("a record made after the press, or within the clock margin before it, is this press", () => {
    expect(madeSincePress("2026-12-25T10:00:03Z", pressed)).toBe(true);
    expect(madeSincePress(new Date(pressed - CLOCK_SKEW_MS).toISOString(), pressed)).toBe(true);
  });
  it("a record made before the margin is an earlier one", () => {
    expect(madeSincePress(new Date(pressed - CLOCK_SKEW_MS - 1).toISOString(), pressed)).toBe(false);
    expect(madeSincePress("2026-12-24T10:00:00Z", pressed)).toBe(false);
  });
  it("no time, or one that cannot be read, decides nothing", () => {
    expect(madeSincePress(null, pressed)).toBeNull();
    expect(madeSincePress(undefined, pressed)).toBeNull();
    expect(madeSincePress("not a date", pressed)).toBeNull();
  });
});
