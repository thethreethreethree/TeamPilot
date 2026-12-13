import { describe, it, expect } from "vitest";
import { activityLevel, activityScore, disengaging } from "../activity";

/** Account activity level (0375; Gong F21.4; the formula is ours, plan R5). */
const T = "2026-11-27";
describe("activity", () => {
  it("no two-way calls is inactive; one in every quarter of the window scores 50 (high)", () => {
    expect(activityLevel(activityScore([], T, 90))).toBe("inactive");
    expect(activityScore(["2026-11-20T12:00:00Z", "2026-10-30T12:00:00Z", "2026-10-07T12:00:00Z", "2026-09-15T12:00:00Z"], T, 90)).toBe(50);
  });
  it("recent counts more than old; more calls add less each (diminishing returns)", () => {
    expect(activityScore(["2026-11-25T12:00:00Z"], T, 90)).toBeGreaterThan(activityScore(["2026-09-05T12:00:00Z"], T, 90));
    const one = activityScore(["2026-11-25T12:00:00Z"], T, 90);
    const two = activityScore(["2026-11-25T12:00:00Z", "2026-11-24T12:00:00Z"], T, 90);
    const three = activityScore(["2026-11-25T12:00:00Z", "2026-11-24T12:00:00Z", "2026-11-23T12:00:00Z"], T, 90);
    expect(two - one).toBeGreaterThan(three - two);
  });
  it("calls outside the window don't count", () => {
    expect(activityScore(["2026-01-01T12:00:00Z"], T, 90)).toBe(0);
  });
  it("levels", () => {
    expect(activityLevel(60)).toBe("high");
    expect(activityLevel(30)).toBe("medium");
    expect(activityLevel(5)).toBe("low");
  });
});

describe("disengaging (C-ACCT-10): was engaged, has gone quiet", () => {
  const today = "2026-12-13T12:00:00Z";
  const daysAgo = (n: number) => new Date(Date.parse(today) - n * 86_400_000).toISOString();
  const base = { twoWayCallsIso: [daysAgo(45), daysAgo(80)], lastReplyAt: null, openDeals: 1, wonDeals: 0 };
  it("two calls 30 to 120 days ago and nothing since is flagged, with the days since the last contact", () => {
    expect(disengaging(base, today)).toEqual({ quietDays: 45, callsBefore: 2 });
  });
  it("a call or a logged reply in the last 30 days clears it", () => {
    expect(disengaging({ ...base, twoWayCallsIso: [...base.twoWayCallsIso, daysAgo(10)] }, today)).toBeNull();
    expect(disengaging({ ...base, lastReplyAt: daysAgo(5) }, today)).toBeNull();
  });
  it("one earlier call is not enough history; calls older than 120 days do not count", () => {
    expect(disengaging({ ...base, twoWayCallsIso: [daysAgo(45)] }, today)).toBeNull();
    expect(disengaging({ ...base, twoWayCallsIso: [daysAgo(45), daysAgo(130)] }, today)).toBeNull();
  });
  it("only a live relationship: a customer counts, a lost-only account does not", () => {
    expect(disengaging({ ...base, openDeals: 0, wonDeals: 1 }, today)).toEqual({ quietDays: 45, callsBefore: 2 });
    expect(disengaging({ ...base, openDeals: 0, wonDeals: 0 }, today)).toBeNull();
  });
  it("an older reply does not shorten the quiet count below the last call", () => {
    expect(disengaging({ ...base, lastReplyAt: daysAgo(35) }, today)).toEqual({ quietDays: 35, callsBefore: 2 });
  });
});
