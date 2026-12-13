import { describe, it, expect } from "vitest";
import { targetReasons, isTarget, REPLY_DAYS } from "../targetAccounts";

/** C-ENG-29: ready for a deal = no open deal, not At risk, and a live signal on record. */
const NOW = Date.parse("2026-12-13T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe("targetReasons", () => {
  it("each live signal is a reason, in words", () => {
    expect(targetReasons({ openDeals: 0, health: { verdict: "healthy", expansion: 2 } }, NOW)).toEqual(["2 openings to sell more in its brief"]);
    expect(targetReasons({ openDeals: 0, lastReplyAt: daysAgo(3) }, NOW)).toEqual(["Replied 3 days ago"]);
    expect(targetReasons({ openDeals: 0, lastReplyAt: daysAgo(0) }, NOW)).toEqual(["Replied today"]);
    expect(targetReasons({ openDeals: 0, activity: { level: "high", calls90: 1 } }, NOW)).toEqual(["High call activity (1 call in 90 days)"]);
    expect(targetReasons({ openDeals: 0, activity: { level: "medium" } }, NOW)).toEqual(["Medium call activity"]);
  });
  it("an open deal or an At-risk brief is never a target, whatever the signals", () => {
    expect(isTarget({ openDeals: 1, health: { verdict: "healthy", expansion: 3 }, lastReplyAt: daysAgo(1) }, NOW)).toBe(false);
    expect(isTarget({ openDeals: 0, health: { verdict: "at_risk", expansion: 3 }, lastReplyAt: daysAgo(1) }, NOW)).toBe(false);
  });
  it("old replies, low activity, no openings and a past win alone are not signals", () => {
    expect(isTarget({ openDeals: 0, lastReplyAt: daysAgo(REPLY_DAYS + 1) }, NOW)).toBe(false);
    expect(isTarget({ openDeals: 0, activity: { level: "low", calls90: 2 } }, NOW)).toBe(false);
    expect(isTarget({ openDeals: 0, health: { verdict: "watch", expansion: 0 } }, NOW)).toBe(false);
    expect(isTarget({ openDeals: 0, wonDeals: 4 }, NOW)).toBe(false);
    expect(isTarget({ openDeals: 0, lastReplyAt: daysAgo(-2) }, NOW)).toBe(false);
  });
  it("a past win is said alongside a live signal", () => {
    expect(targetReasons({ openDeals: 0, wonDeals: 1, lastReplyAt: daysAgo(REPLY_DAYS) }, NOW)).toEqual([`Replied ${REPLY_DAYS} days ago`, "Bought before"]);
  });
});
