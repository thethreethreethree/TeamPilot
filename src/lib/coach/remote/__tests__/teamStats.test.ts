import { describe, it, expect } from "vitest";
import { gapTo, teamCallStats, teamStatsCsv, weekOf, weeklyCallStats, type StatRow } from "../teamStats";

const row = (o: Partial<StatRow>): StatRow => ({ sessionId: "s", repId: "r", version: 1, talkRatioTime: null, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: null, repWpm: null, ...o });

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


describe("weeklyCallStats (C-CI-73)", () => {
  it("weeks start Monday UTC", () => {
    expect(weekOf("2026-12-13T23:00:00Z")).toBe("2026-12-07"); // a Sunday
    expect(weekOf("2026-12-07T00:00:00Z")).toBe("2026-12-07"); // a Monday
  });
  const at = (o: Partial<StatRow>, startedAt: string) => ({ ...row(o), startedAt });
  const rows = [
    at({ sessionId: "a1", repId: "ana", version: 1, talkRatioTime: 0.9 }, "2026-11-24T10:00:00Z"),
    at({ sessionId: "a1", repId: "ana", version: 2, talkRatioTime: 0.5 }, "2026-11-24T10:00:00Z"), // latest version wins
    at({ sessionId: "b1", repId: "bo", talkRatioTime: 0.3 }, "2026-11-25T10:00:00Z"),
    at({ sessionId: "a2", repId: "ana", talkRatioTime: 0.7 }, "2026-12-08T10:00:00Z"),
  ];
  it("each week from the period's first to now, a quiet week kept as a gap", () => {
    const w = weeklyCallStats(rows, "2026-11-23T00:00:00Z", "2026-12-13T12:00:00Z");
    expect(w.map((x) => [x.week, x.calls, x.talkRatioTime])).toEqual([
      ["2026-11-23", 2, 0.4],
      ["2026-11-30", 0, null],
      ["2026-12-07", 1, 0.7],
    ]);
  });
  it("one rep", () => {
    const w = weeklyCallStats(rows, "2026-11-23T00:00:00Z", "2026-12-13T12:00:00Z", "ana");
    expect(w.map((x) => [x.calls, x.talkRatioTime])).toEqual([[1, 0.5], [0, null], [1, 0.7]]);
  });
});

describe("teamStatsCsv (C-CI-71)", () => {
  const A = (o: object) => ({ calls: 0, talkRatioTime: null, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: null, repWpm: null, ...o });
  it("period rows then weeks, plain units, unmeasured left empty, formula cells neutralized", () => {
    const csv = teamStatsCsv({
      team: A({ calls: 2, talkRatioTime: 0.456, longestRepMonologueMs: 75_000 }),
      reps: [{ repId: "a", name: "=HYPERLINK(1)", ...A({ calls: 2, patienceMs: 1234 }) }],
      weeks: [{ week: "2026-12-07", ...A({ calls: 2, talkRatioTime: 0.5 }) }],
      repWeeks: { a: [{ week: "2026-12-07", ...A({ calls: 2 }) }] },
    });
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("who,week,calls,talk_ratio_pct,longest_monologue_s,longest_customer_story_s,patience_s,questions_per_hour,interactivity,words_per_minute");
    expect(lines[1]).toBe("Team,whole period,2,45.6,75,,,,,");
    expect(lines[2]).toMatch(/^'=HYPERLINK\(1\),whole period,2,,,,1.2,,,$/);
    expect(lines[3]).toBe("Team,2026-12-07,2,50,,,,,,");
    expect(lines).toHaveLength(5);
  });
});

describe("weeks in the company time zone (review 2026-12-13)", () => {
  it("a Sunday evening call in New York is that week, not the next (UTC says Monday)", () => {
    expect(weekOf("2026-12-14T02:00:00Z")).toBe("2026-12-14");
    expect(weekOf("2026-12-14T02:00:00Z", "America/New_York")).toBe("2026-12-07");
    expect(weekOf("2026-12-14T02:00:00Z", "Not/AZone")).toBe("2026-12-14");
  });
  it("a period that starts mid week marks its first week as a part week; a Monday start does not", () => {
    const mid = weeklyCallStats([], "2026-11-26T12:00:00Z", "2026-12-13T12:00:00Z", undefined, "America/New_York");
    expect(mid[0]).toMatchObject({ week: "2026-11-23", from: "2026-11-26" });
    expect(mid[1]?.from).toBeUndefined();
    const monday = weeklyCallStats([], "2026-11-23T12:00:00Z", "2026-12-13T12:00:00Z");
    expect(monday[0]?.from).toBeUndefined();
  });
});

describe("weeks start on the company's week-start day (review 2026-12-13)", () => {
  it("a Sunday-start company groups Sunday with the week ahead; Monday stays the default; a bad value falls back", () => {
    expect(weekOf("2026-12-13T12:00:00Z", "UTC", 0)).toBe("2026-12-13"); // Sunday starts its own week
    expect(weekOf("2026-12-12T12:00:00Z", "UTC", 0)).toBe("2026-12-06"); // Saturday belongs to the week begun last Sunday
    expect(weekOf("2026-12-13T12:00:00Z")).toBe("2026-12-07");
    expect(weekOf("2026-12-13T12:00:00Z", "UTC", 9)).toBe("2026-12-07");
    const rows = [{ repId: "r1", repName: "R", score: 80, outcome: null, startedAt: "2026-12-13T12:00:00Z" }] as never;
    const weeks = weeklyCallStats(rows, "2026-12-06T00:00:00Z", "2026-12-14T00:00:00Z", undefined, "UTC", 0);
    expect(weeks.map((w) => w.week)).toEqual(["2026-12-06", "2026-12-13"]);
  });
});

describe("talking speed in team stats (C-CI-64)", () => {
  it("averages only calls that have it, so an older call is never a zero, and exports it rounded", () => {
    const out = teamCallStats([
      row({ sessionId: "a", repId: "ana", repWpm: 120 }),
      row({ sessionId: "b", repId: "ana", repWpm: 141 }),
      row({ sessionId: "c", repId: "ana", repWpm: null }),
    ], new Map([["ana", "Ana"]]));
    expect(out.team.repWpm).toBe(130.5);
    expect(out.team.calls).toBe(3);
    const csv = teamStatsCsv({ team: out.team, reps: [] }).trim().split("\r\n");
    expect(csv[1]!.endsWith(",131")).toBe(true);
  });
});
