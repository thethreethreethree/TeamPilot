import { describe, it, expect } from "vitest";
import { gapTo, teamCallStats, type StatRow } from "../teamStats";

const row = (o: Partial<StatRow>): StatRow => ({ sessionId: "s", repId: "r", version: 1, talkRatioTime: null, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: null, ...o });

describe("teamCallStats (F10.9)", () => {
  const out = teamCallStats(
    [
      row({ sessionId: "a1", repId: "ana", version: 1, talkRatioTime: 0.9 }),
      row({ sessionId: "a1", repId: "ana", version: 2, talkRatioTime: 0.5, interactivity: 4 }), // latest version wins
      row({ sessionId: "a2", repId: "ana", talkRatioTime: 0.7, interactivity: null }), // not measurable ≠ 0
      row({ sessionId: "b1", repId: "bo", talkRatioTime: 0.3, interactivity: 8 }),
    ],
    new Map([["ana", "Ana"], ["bo", "Bo"]]),
  );
  it("one row per call (its latest version), averaged per rep over measurable calls only", () => {
    const ana = out.reps.find((r) => r.repId === "ana")!;
    expect(ana.calls).toBe(2);
    expect(ana.talkRatioTime).toBeCloseTo(0.6);
    expect(ana.interactivity).toBe(4);
    expect(ana.patienceMs).toBeNull();
  });
  it("the team row averages over calls, not reps; rows are alphabetical", () => {
    expect(out.team.calls).toBe(3);
    expect(out.team.talkRatioTime).toBeCloseTo((0.5 + 0.7 + 0.3) / 3);
    expect(out.reps.map((r) => r.name)).toEqual(["Ana", "Bo"]);
  });
});

describe("readiness benchmark (C-ENAB-39)", () => {
  const rows = [
    row({ sessionId: "a1", repId: "ana", talkRatioTime: 0.4 }),
    row({ sessionId: "a2", repId: "ana", talkRatioTime: 0.6 }),
    row({ sessionId: "b1", repId: "bo", talkRatioTime: 0.8 }),
  ];
  it("averages the named reps' calls; null with none named or none with calls", () => {
    expect(teamCallStats(rows, new Map(), new Set(["ana"])).benchmark?.talkRatioTime).toBeCloseTo(0.5);
    expect(teamCallStats(rows, new Map()).benchmark).toBeNull();
    expect(teamCallStats(rows, new Map(), new Set(["nobody"])).benchmark).toBeNull();
  });
  it("the gap is rep minus benchmark in the stat's unit; null when either side wasn't measured", () => {
    const out = teamCallStats(rows, new Map(), new Set(["ana"]));
    const bo = out.reps.find((r) => r.repId === "bo")!;
    expect(gapTo(bo, out.benchmark, "talkRatioTime")).toBeCloseTo(0.3);
    expect(gapTo(bo, out.benchmark, "patienceMs")).toBeNull();
    expect(gapTo(bo, null, "talkRatioTime")).toBeNull();
  });
});

