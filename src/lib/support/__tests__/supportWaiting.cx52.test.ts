import { describe, it, expect } from "vitest";
import { supportWaiting } from "../supportWaiting";

/**
 * Cross-exam round 52 (info). 0604's order compares answered_at and last_reply_at in Postgres, to the microsecond;
 * supportWaiting() compares Date.parse() of the same strings, to the millisecond. A reply 0.5 ms after the answer is
 * waiting to the SQL (listed first) and not waiting to the count. Fails on 357c2525e.
 */
describe("cx52: supportWaiting agrees with 0604 below a millisecond", () => {
  it("a reply 500 microseconds after the answer waits, as the inbox's order says", () => {
    expect(supportWaiting({ status: "fixed", answered_at: "2026-12-26T10:00:00.1234+00:00", last_reply_at: "2026-12-26T10:00:00.1239+00:00" })).toBe("replied");
  });
});

describe("laterThan", () => {
  it("decides by the millisecond first, then the microseconds, and never on an unreadable time", async () => {
    const { laterThan } = await import("../supportWaiting");
    expect(laterThan("2026-12-26T10:00:00.124+00:00", "2026-12-26T10:00:00.1239+00:00")).toBe(true);
    expect(laterThan("2026-12-26T10:00:00.1234+00:00", "2026-12-26T10:00:00.1234+00:00")).toBe(false);
    expect(laterThan("2026-12-26T10:00:00.123456+00:00", "2026-12-26T10:00:00.123455+00:00")).toBe(true);
    expect(laterThan("2026-12-26T10:00:00.123+00:00", "2026-12-26T10:00:00.123001+00:00")).toBe(false);
    expect(laterThan("2026-12-26T12:00:00.1239+02:00", "2026-12-26T10:00:00.1234+00:00")).toBe(true);
    expect(laterThan("not a time", "2026-12-26T10:00:00Z")).toBe(false);
  });
});
