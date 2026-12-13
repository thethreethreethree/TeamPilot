import { describe, it, expect } from "vitest";
import { MIN_SCORED, MIN_TEAM_REPS, MIN_TOP_REPS, teamNorms } from "../teamNorms";
import type { StatRow } from "../teamStats";

/**
 * C-CI-72: team and top-performer norms, never anyone by name and never a group small enough to be one person. Both
 * sides of every size rule are pinned: enough people → shown; one fewer → null.
 */
const row = (repId: string, n: number, talk: number): StatRow => ({
  sessionId: `${repId}-${n}`, repId, version: 1, talkRatioTime: talk, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: 10, repWpm: null,
});
const reps = (k: number) => Array.from({ length: k }, (_, i) => `r${i}`);
const scored = (repId: string, total: number, times = MIN_SCORED) => Array.from({ length: times }, () => ({ repId, total }));

describe("teamNorms", () => {
  it("the team average is per call, and only with at least MIN_TEAM_REPS people", () => {
    const rows = reps(MIN_TEAM_REPS).flatMap((r, i) => [row(r, 1, 0.4 + i * 0.1), row(r, 2, 0.4 + i * 0.1)]);
    const n = teamNorms(rows, []);
    expect(n.teamReps).toBe(MIN_TEAM_REPS);
    expect(n.team!.talkRatioTime).toBeCloseTo(0.55);
    expect(n.team!.calls).toBe(MIN_TEAM_REPS * 2);
    expect(teamNorms(rows.filter((r) => r.repId !== "r0"), []).team).toBeNull();
  });
  it("top performers: the top quarter by score, at least MIN_TOP_REPS people, each with MIN_SCORED scored calls", () => {
    const ids = reps(8);
    const rows = ids.map((r, i) => row(r, 1, i / 10));
    const scores = ids.flatMap((r, i) => scored(r, 50 + i * 5)); // r7 and r6 score highest
    const n = teamNorms(rows, scores);
    expect(n.topReps).toBe(MIN_TOP_REPS);
    expect(n.top!.talkRatioTime).toBeCloseTo((0.7 + 0.6) / 2);
    // Seven scored people → a top quarter of 2 still; six → 2; five → 2; four → 1 person: withheld.
    expect(teamNorms(rows, ids.slice(0, 4).flatMap((r, i) => scored(r, 50 + i))).top).toBeNull();
    expect(teamNorms(rows, ids.slice(0, 5).flatMap((r, i) => scored(r, 50 + i))).topReps).toBe(2);
  });
  it("too few scored calls don't count toward the ranking; scores without calls in the period are ignored", () => {
    const ids = reps(8);
    const rows = ids.map((r, i) => row(r, 1, i / 10));
    const thin = ids.flatMap((r, i) => scored(r, 50 + i, MIN_SCORED - 1));
    expect(teamNorms(rows, thin).top).toBeNull();
    const ghosts = ["x1", "x2", "x3", "x4", "x5"].flatMap((r) => scored(r, 99));
    expect(teamNorms(rows, [...ghosts, ...ids.slice(0, 4).flatMap((r) => scored(r, 60))]).top).toBeNull();
  });
});
