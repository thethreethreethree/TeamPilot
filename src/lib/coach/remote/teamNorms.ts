import { STAT_KEYS, teamCallStats, type Averages, type StatRow } from "./teamStats";

/**
 * Gong gap C-CI-72 (founder picker 2026-12-12, Call collaboration batch): a rep compares a call with their team and
 * their top performers, not only with themselves. Both are the company's OWN norms (never a Gong benchmark, docs/04),
 * over the same 30 days of phone/video calls the rep's own average uses, and never name anyone:
 *
 *   · team — the average over every call in the period (teamCallStats' team row: per call, not per rep). Shown only
 *     when at least MIN_TEAM_REPS people had calls, so no one teammate's numbers can be read off it.
 *   · top performers — the people in the top quarter by average call score (pitch scores in the period, each with at
 *     least MIN_SCORED scored calls), and the average of THEIR calls' stats. Shown only when the group is at least
 *     MIN_TOP_REPS people, so it can't be one person's numbers. "Top" is by the score the company coaches to — the
 *     scored result, not any of these stats — so the stats are what the best-scoring people do, not a target.
 * Pure: the caller reads the rows (service role, pinned to the company) and the scores.
 */
export const MIN_TEAM_REPS = 4;
export const MIN_SCORED = 3;
export const MIN_TOP_REPS = 2;
export const NORM_DAYS = 30;

export type Norms = { team: Averages | null; top: Averages | null; teamReps: number; topReps: number };

/**
 * Who the top performers are — the ONE rule, used by the call page's norms (C-CI-72) and the managers' readiness
 * benchmark (C-ENAB-39) alike, so the two can't drift: the top quarter by average call score among people with calls
 * in the period and at least MIN_SCORED scored calls; null when that group would be smaller than MIN_TOP_REPS.
 */
export function topPerformerIds(withCalls: ReadonlySet<string>, scores: Array<{ repId: string; total: number }>): Set<string> | null {
  const byRep = new Map<string, number[]>();
  for (const s of scores) if (Number.isFinite(s.total)) byRep.set(s.repId, [...(byRep.get(s.repId) ?? []), s.total]);
  const ranked = [...byRep.entries()]
    .filter(([repId, xs]) => xs.length >= MIN_SCORED && withCalls.has(repId))
    .map(([repId, xs]) => ({ repId, avg: xs.reduce((a, b) => a + b, 0) / xs.length }))
    .sort((a, b) => b.avg - a.avg || a.repId.localeCompare(b.repId));
  const size = Math.ceil(ranked.length / 4);
  return size >= MIN_TOP_REPS ? new Set(ranked.slice(0, size).map((r) => r.repId)) : null;
}

export function teamNorms(rows: StatRow[], scores: Array<{ repId: string; total: number }>): Norms {
  const { reps, team } = teamCallStats(rows, new Map());
  const teamReps = reps.length;
  const topIds = topPerformerIds(new Set(reps.map((r) => r.repId)), scores);
  const top = topIds ? teamCallStats(rows.filter((r) => topIds.has(r.repId)), new Map()).team : null;
  return {
    team: teamReps >= MIN_TEAM_REPS ? team : null,
    top: top && STAT_KEYS.some((k) => top[k] !== null) ? top : null,
    teamReps,
    topReps: topIds?.size ?? 0,
  };
}
