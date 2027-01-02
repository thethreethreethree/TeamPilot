import { describe, it, expect } from "vitest";
import { computeAdoption, weekOf } from "../adoption";

describe("computeAdoption", () => {
  const created = "2026-11-02T00:00:00Z";
  const calls = [
    { sessionId: "old", repId: "a", startedAt: "2026-10-30T10:00:00Z", version: 1 }, // before the tracker: never counted
    { sessionId: "s1", repId: "a", startedAt: "2026-11-03T10:00:00Z", version: 1 },
    { sessionId: "s2", repId: "a", startedAt: "2026-11-04T10:00:00Z", version: 2 },
    { sessionId: "s3", repId: "b", startedAt: "2026-11-10T10:00:00Z", version: 1 },
  ];
  const hits = [
    { sessionId: "old", version: 1 }, // a backfilled hit on an uncounted call
    { sessionId: "s1", version: 1 },
    { sessionId: "s2", version: 1 }, // only an OLDER version said it — the current one (2) doesn't
    { sessionId: "s3", version: 1 },
  ];
  const r = computeAdoption(created, calls, hits);
  it("counts only calls since the tracker started listening, on their current transcript", () => {
    expect(r).toMatchObject({ calls: 3, said: 2 });
    expect(r.rate).toBeCloseTo(2 / 3);
  });
  it("per rep and per week (Monday-start)", () => {
    expect(r.reps).toEqual(expect.arrayContaining([{ repId: "a", calls: 2, said: 1, rate: 0.5 }, { repId: "b", calls: 1, said: 1, rate: 1 }]));
    expect(r.weeks).toEqual([
      { weekStart: "2026-11-02", calls: 2, said: 1, rate: 0.5 },
      { weekStart: "2026-11-09", calls: 1, said: 1, rate: 1 },
    ]);
  });
  it("no calls → no rate (not 0%)", () => {
    expect(computeAdoption(created, [], []).rate).toBeNull();
  });
  it("weekOf is the Monday on or before", () => {
    expect(weekOf("2026-11-08T23:00:00Z")).toBe("2026-11-02"); // Sunday
    expect(weekOf("2026-11-09T00:30:00Z")).toBe("2026-11-09");
  });
});

import { currentGoal, goalStatus } from "../adoption";
describe("adoption goals", () => {
  it("at least / at most against the actual share; no calls or no goal → no verdict", () => {
    expect(goalStatus({ direction: "at_least", targetPct: 60 }, 0.6)).toBe("met");
    expect(goalStatus({ direction: "at_least", targetPct: 60 }, 0.59)).toBe("not_met");
    expect(goalStatus({ direction: "at_most", targetPct: 5 }, 0.04)).toBe("met");
    expect(goalStatus({ direction: "at_most", targetPct: 5 }, 0.2)).toBe("not_met");
    expect(goalStatus(null, 0.5)).toBeNull();
    expect(goalStatus({ direction: "at_least", targetPct: 60 }, null)).toBeNull();
  });
  it("the latest row wins; a row with no target clears the goal", () => {
    expect(currentGoal([{ id: 1, direction: "at_least", target_pct: 50 }, { id: 2, direction: "at_most", target_pct: 10 }])).toEqual({ direction: "at_most", targetPct: 10 });
    expect(currentGoal([{ id: 2, direction: null, target_pct: null }, { id: 1, direction: "at_least", target_pct: 50 }])).toBeNull();
    expect(currentGoal([])).toBeNull();
  });
});

describe("adoption counts only the calls a tracker listens to (2026-11-26)", () => {
  it("calls after a tracker's end date, or of another call type, are not 'didn't say it'", async () => {
    const { computeAdoption } = await import("../adoption");
    const calls = [
      { sessionId: "a", repId: "r1", startedAt: "2026-11-10T10:00:00Z", version: 1, channel: "video" },
      { sessionId: "b", repId: "r1", startedAt: "2026-11-11T10:00:00Z", version: 1, channel: "phone" }, // other call type
      { sessionId: "c", repId: "r1", startedAt: "2026-11-25T10:00:00Z", version: 1, channel: "video" }, // after the end date
    ];
    const hits = [{ sessionId: "a", version: 1 }];
    expect(computeAdoption("2026-11-01T00:00:00Z", calls, hits)).toMatchObject({ calls: 3, said: 1 }); // no scope: as before
    expect(computeAdoption("2026-11-01T00:00:00Z", calls, hits, { ends_on: "2026-11-20", channels: ["video"] })).toMatchObject({ calls: 1, said: 1, rate: 1 });
  });
});


describe("computeAdoption — a dated tracker on the company's calendar (2026-12-06)", () => {
  it("a New York call at 22:00 on the last day counts; the same call on UTC days wouldn't", () => {
    const calls = [{ sessionId: "late", repId: "r1", startedAt: "2026-11-21T03:00:00Z", version: 1 }]; // 22:00 on 20 Nov, New York
    const hits = [{ sessionId: "late", version: 1 }];
    expect(computeAdoption("2026-11-01T00:00:00Z", calls, hits, { ends_on: "2026-11-20", timeZone: "America/New_York" })).toMatchObject({ calls: 1, said: 1 });
    expect(computeAdoption("2026-11-01T00:00:00Z", calls, hits, { ends_on: "2026-11-20" })).toMatchObject({ calls: 0, said: 0 });
  });
});

import { dealAdoption } from "../adoption";
/**
 * A tracker limited to deal stages (0420) only listens to calls whose deal was at one of them (trackerScan.ts), so a
 * call at another stage, or on no deal, is not a "didn't say it" (2026-12-08). Same stage matching as the scan (stageKey).
 */
describe("adoption of a staged tracker", () => {
  const created = "2026-11-02T00:00:00Z";
  const at = "2026-11-03T10:00:00Z";
  const calls = [
    { sessionId: "demo", repId: "a", startedAt: at, version: 1, stageAtCall: "Demo" },
    { sessionId: "demo2", repId: "a", startedAt: at, version: 1, stageAtCall: "  demo " },
    { sessionId: "proposal", repId: "a", startedAt: at, version: 1, stageAtCall: "Proposal" },
    { sessionId: "nodeal", repId: "b", startedAt: at, version: 1, stageAtCall: null },
  ];
  const hits = [{ sessionId: "demo", version: 1 }];
  it("counts only the calls at its stages, matched the way the scan matches them", () => {
    const r = computeAdoption(created, calls, hits, { stages: ["Demo"] });
    expect(r).toMatchObject({ calls: 2, said: 1, rate: 0.5 });
    expect(r.reps).toEqual([{ repId: "a", calls: 2, said: 1, rate: 0.5 }]);
  });
  it("a tracker with no stages still counts every call", () => {
    expect(computeAdoption(created, calls, hits, { stages: null })).toMatchObject({ calls: 4, said: 1 });
    expect(computeAdoption(created, calls, hits, { stages: [] })).toMatchObject({ calls: 4, said: 1 });
  });
  it("by deal too: a deal whose only call was at another stage isn't in the count", () => {
    const dealOf = new Map([["demo", "d1"], ["proposal", "d2"]]);
    const r = dealAdoption(created, calls, hits, { stages: ["Demo"] }, dealOf, new Map());
    expect({ deals: r.deals, said: r.said }).toEqual({ deals: 1, said: 1 });
  });
});

describe("computeAdoption: a smart tracker's unread calls (0561)", () => {
  it("leaves out a call its AI read failed on, instead of counting it as not said", () => {
    const calls = [
      { sessionId: "a", repId: "r1", startedAt: "2026-12-10T10:00:00Z", version: 1 },
      { sessionId: "b", repId: "r1", startedAt: "2026-12-11T10:00:00Z", version: 1 },
    ];
    const hits = [{ sessionId: "a", version: 1 }];
    expect(computeAdoption("2026-12-01T00:00:00Z", calls, hits).rate).toBe(0.5);
    const r = computeAdoption("2026-12-01T00:00:00Z", calls, hits, { unread: new Set(["b"]) });
    expect([r.calls, r.said, r.rate]).toEqual([1, 1, 1]);
  });
});

// Review round 75 (0621): a switched-off tracker listens to no call that started after it went off, so those calls
// aren't "didn't say it"; one whose moment wasn't kept listens on, as before.
describe("computeAdoption: a switched-off tracker (0621 until)", () => {
  const c = (id: string, at: string) => ({ sessionId: id, repId: "r1", startedAt: at, version: 1 });
  const calls = [c("a", "2027-01-05T10:00:00Z"), c("b", "2027-01-07T10:00:00Z"), c("d", "2027-01-08T10:00:00Z")];
  it("counts only the calls before it went off", () => {
    const r = computeAdoption("2027-01-01T00:00:00Z", calls, [{ sessionId: "a", version: 1 }], { until: "2027-01-06T00:00:00Z" });
    expect(r.calls).toBe(1);
    expect(r.said).toBe(1);
  });
  it("with no moment, every call still counts", () => {
    expect(computeAdoption("2027-01-01T00:00:00Z", calls, [{ sessionId: "a", version: 1 }], { until: null }).calls).toBe(3);
  });
});
