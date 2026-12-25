import { describe, expect, it } from "vitest";
import { MIN_BASE_CALLS, MIN_GROUP_CALLS, MIN_RECENT_CALLS, TOP_TRACKERS, topPerformerBehaviors, trackerTrends, unusualCalls, type InsightTracker } from "../dailyInsights";
import type { AdoptionCall, AdoptionHit } from "../adoption";
import type { StatRow } from "../teamStats";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
const tracker = (id: string, name = id): InsightTracker => ({ id, name, listensSince: "2026-01-01T00:00:00Z", scope: {} });
/** `recent` calls in the last 7 days and `base` calls in the 28 before, the first `recentSaid`/`baseSaid` of each mention it. */
function window(recent: number, base: number, recentSaid: number, baseSaid: number, prefix = "s") {
  const calls: AdoptionCall[] = [];
  const hits: AdoptionHit[] = [];
  for (let i = 0; i < recent; i++) {
    calls.push({ sessionId: `${prefix}r${i}`, repId: "r1", startedAt: at(1 + (i % 5)), version: 1 });
    if (i < recentSaid) hits.push({ sessionId: `${prefix}r${i}`, version: 1 });
  }
  for (let i = 0; i < base; i++) {
    calls.push({ sessionId: `${prefix}b${i}`, repId: "r1", startedAt: at(8 + (i % 20)), version: 1 });
    if (i < baseSaid) hits.push({ sessionId: `${prefix}b${i}`, version: 1 });
  }
  return { calls, hits };
}

describe("trackerTrends", () => {
  it("compares the recent rate with the 28 days before, in points, with both samples", () => {
    const { calls, hits } = window(10, 20, 6, 4);
    const r = trackerTrends([tracker("t1", "Pricing")], calls, new Map([["t1", hits]]), NOW, 7);
    expect(r.trends).toEqual([{ trackerId: "t1", name: "Pricing", recent: { calls: 10, said: 6, rate: 0.6 }, base: { calls: 20, said: 4, rate: 0.2 }, changePts: 40 }]);
    expect(r.withheld).toBe(0);
  });

  it("withholds a tracker below the minimum on either side", () => {
    const few = window(MIN_RECENT_CALLS - 1, MIN_BASE_CALLS, 9, 0);
    expect(trackerTrends([tracker("t1")], few.calls, new Map([["t1", few.hits]]), NOW, 7)).toMatchObject({ trends: [], withheld: 1 });
    const thinBase = window(MIN_RECENT_CALLS, MIN_BASE_CALLS - 1, 9, 0);
    expect(trackerTrends([tracker("t1")], thinBase.calls, new Map([["t1", thinBase.hits]]), NOW, 7)).toMatchObject({ trends: [], withheld: 1 });
  });

  it("puts the biggest move first, up or down, leaves out the unchanged and keeps the top few", () => {
    const { calls } = window(10, 20, 0, 0);
    const hitsFor = (recentSaid: number, baseSaid: number) => window(10, 20, recentSaid, baseSaid).hits;
    const trackers = ["a", "b", "c", "d", "e", "f", "g"].map((x) => tracker(x));
    const hits = new Map([
      ["a", hitsFor(1, 2)], // 10 → 10: unchanged
      ["b", hitsFor(9, 2)], // +80
      ["c", hitsFor(0, 18)], // -90
      ["d", hitsFor(3, 2)], // +20
      ["e", hitsFor(4, 2)], // +30
      ["f", hitsFor(5, 2)], // +40
      ["g", hitsFor(6, 2)], // +50
    ]);
    const r = trackerTrends(trackers, calls, hits, NOW, 7);
    expect(r.trends.map((t) => [t.trackerId, t.changePts])).toEqual([["c", -90], ["b", 80], ["g", 50], ["f", 40], ["e", 30]]);
    expect(r.trends).toHaveLength(TOP_TRACKERS);
    expect(r.unchanged).toBe(1);
  });

  it("a tracker whose rate did not move is counted as unchanged, not listed as a trend", () => {
    const { calls, hits } = window(10, 20, 2, 4);
    const r = trackerTrends([tracker("t1")], calls, new Map([["t1", hits]]), NOW, 7);
    expect(r).toMatchObject({ trends: [], unchanged: 1, withheld: 0 });
  });

  it("counts a call only in its own window (the last day against the 28 before it)", () => {
    const { calls, hits } = window(10, 20, 10, 0);
    // With a one-day window most of the "recent" calls fall into the base: too few recent calls to compare.
    expect(trackerTrends([tracker("t1")], calls, new Map([["t1", hits]]), NOW, 1)).toMatchObject({ trends: [], withheld: 1 });
  });
});

const row = (i: number, over: Partial<StatRow> = {}, daysAgo = 10): StatRow & { startedAt: string } => ({
  sessionId: `c${i}`, repId: "r1", version: 1, startedAt: at(daysAgo),
  talkRatioTime: 0.5, longestRepMonologueMs: 60_000, longestCustomerStoryMs: 30_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 10, repWpm: 150,
  ...over,
});

describe("unusualCalls", () => {
  it("names nothing below the team baseline and says how many calls are still needed", () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(i, i === 0 ? { talkRatioTime: 0.99 } : {}, i === 0 ? 1 : 10));
    expect(unusualCalls(rows, NOW, 7)).toMatchObject({ baselineCalls: 12, needed: 8, calls: [] });
  });

  it("flags only the recent window's calls that are further out than 9 in 10, newest first", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(i, { talkRatioTime: 0.4 + (i % 10) * 0.01 }));
    rows.push(row(100, { talkRatioTime: 0.95 }, 2), row(101, { talkRatioTime: 0.97 }, 1), row(102, { talkRatioTime: 0.99 }, 20));
    const r = unusualCalls(rows, NOW, 7);
    expect(r.needed).toBe(0);
    expect(r.calls.map((c) => c.sessionId)).toEqual(["c101", "c100"]);
    expect(r.calls[0]!.kinds).toEqual(["talked_most"]);
  });

  it("uses each call's latest transcript only", () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(i));
    rows.push(row(200, { talkRatioTime: 0.99, version: 1 }, 1), row(200, { talkRatioTime: 0.5, version: 2 }, 1));
    expect(unusualCalls(rows, NOW, 7).calls).toEqual([]);
  });
});

describe("topPerformerBehaviors", () => {
  // 8 reps with calls; scores make r1 and r2 the top quarter.
  const reps = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"];
  const scores = reps.flatMap((r, i) => [0, 1, 2].map(() => ({ repId: r, total: 90 - i * 5 })));
  const rowsFor = (perRep: number, topTalk = 0.4, restTalk = 0.6) =>
    reps.flatMap((r) => Array.from({ length: perRep }, (_, i) => ({ ...row(0), sessionId: `${r}-${i}`, repId: r, talkRatioTime: r === "r1" || r === "r2" ? topTalk : restTalk })));

  it("shows top against rest with means and sample sizes", () => {
    const r = topPerformerBehaviors(rowsFor(5), scores);
    expect(r).toMatchObject({ topReps: 2, restReps: 6, reason: null });
    const talk = r.behaviors.find((b) => b.key === "talkRatioTime")!;
    expect(talk).toMatchObject({ topCalls: 10, restCalls: 30 });
    expect(talk.top).toBeCloseTo(0.4);
    expect(talk.rest).toBeCloseTo(0.6);
    expect(r.behaviors[0]!.key).toBe("talkRatioTime"); // the only stat that differs comes first
  });

  it("hides a stat with too few measured calls on either side", () => {
    const r = topPerformerBehaviors(rowsFor(4), scores); // top side: 8 calls < MIN_GROUP_CALLS
    expect(MIN_GROUP_CALLS).toBeGreaterThan(8);
    expect(r.behaviors).toEqual([]);
  });

  it("names no top performers without enough scored people", () => {
    expect(topPerformerBehaviors(rowsFor(5), scores.slice(0, 9))).toMatchObject({ reason: "not_enough_scored", behaviors: [] });
  });

  it("needs two top performers, so a group of three people names none", () => {
    const three = ["r1", "r2", "r3"];
    const rows = three.flatMap((r) => Array.from({ length: 12 }, (_, i) => ({ ...row(0), sessionId: `${r}-${i}`, repId: r })));
    const sc = three.flatMap((r, i) => [0, 1, 2].map(() => ({ repId: r, total: 90 - i })));
    expect(topPerformerBehaviors(rows, sc)).toMatchObject({ reason: "not_enough_scored", topReps: 0, behaviors: [] });
    // Five people: two top performers and three in the rest, so neither side is one person.
    const five = ["r1", "r2", "r3", "r4", "r5"];
    const rows5 = five.flatMap((r) => Array.from({ length: 12 }, (_, i) => ({ ...row(0), sessionId: `${r}-${i}`, repId: r })));
    const sc5 = five.flatMap((r, i) => [0, 1, 2].map(() => ({ repId: r, total: 90 - i })));
    expect(topPerformerBehaviors(rows5, sc5)).toMatchObject({ reason: null, topReps: 2, restReps: 3 });
  });
});
