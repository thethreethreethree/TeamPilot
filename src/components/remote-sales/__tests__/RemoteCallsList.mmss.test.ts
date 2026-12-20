import { describe, it, expect } from "vitest";
import { mmss } from "../RemoteCallsList";

/** Review 2026-12-21: a live call's length is fractional, and rounding only the seconds showed 299.6 s as "4:60". */
describe("call length on Recordings", () => {
  it("rounds the whole length before splitting minutes and seconds", () => {
    expect(mmss(299.6)).toBe("5:00");
    expect(mmss(59.5)).toBe("1:00");
    expect(mmss(125.4)).toBe("2:05");
    expect(mmss(0)).toBe("0:00");
    expect(mmss(null)).toBe("—");
  });
});
