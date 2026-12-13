/**
 * Team call stats (2026-11-25; Gong ledger F10.9 "Team page controls": a team-level stats page with a period). Per rep
 * over a window of their phone/video calls: how many calls, and the average of each interaction stat (0277), counting
 * only the calls where that stat could be measured — a null means "not measurable on this call", never zero. One
 * stats row per call: its latest transcript version. A team row averages over every call, not over reps, so a rep with
 * one call doesn't weigh the same as one with forty. Rows alphabetical: these are the team's own norms, not a ranking
 * and never a Gong benchmark (docs/04). Pure.
 */
export type StatRow = {
  sessionId: string;
  repId: string;
  version: number;
  talkRatioTime: number | null;
  longestRepMonologueMs: number | null;
  longestCustomerStoryMs: number | null;
  interactivity: number | null;
  patienceMs: number | null;
  repQuestionsPerHour: number | null;
};
export const STAT_KEYS = ["talkRatioTime", "longestRepMonologueMs", "longestCustomerStoryMs", "interactivity", "patienceMs", "repQuestionsPerHour"] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Averages = Record<StatKey, number | null> & { calls: number };
export type RepStats = Averages & { repId: string; name: string };

function average(rows: StatRow[]): Averages {
  const out = { calls: rows.length } as Averages;
  for (const k of STAT_KEYS) {
    const vals = rows.map((r) => r[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    out[k] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }
  return out;
}

/**
 * C-ENAB-39 readiness benchmarking: the manager names the reps to measure others against (their own judgment of who
 * is ready — the System doesn't pick "top performers"). The benchmark averages those reps' calls, as the team row does;
 * null when none were named or none of them has a call in the period.
 */
export function teamCallStats(rows: StatRow[], names: Map<string, string>, benchmark: ReadonlySet<string> = new Set()): { reps: RepStats[]; team: Averages; benchmark: Averages | null } {
  const latest = new Map<string, StatRow>();
  for (const r of rows) {
    const had = latest.get(r.sessionId);
    if (!had || r.version > had.version) latest.set(r.sessionId, r);
  }
  const calls = [...latest.values()];
  const byRep = new Map<string, StatRow[]>();
  for (const c of calls) byRep.set(c.repId, [...(byRep.get(c.repId) ?? []), c]);
  const reps = [...byRep.entries()]
    .map(([repId, rs]) => ({ repId, name: names.get(repId) ?? "Unnamed teammate", ...average(rs) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const benchCalls = calls.filter((c) => benchmark.has(c.repId));
  return { reps, team: average(calls), benchmark: benchCalls.length ? average(benchCalls) : null };
}

/**
 * A rep's distance from the benchmark on one stat, in the stat's own unit (rep minus benchmark); null when either side
 * couldn't be measured. Said as a difference, never as better or worse: a lower talk ratio or a longer pause isn't good
 * or bad on its own, and the manager reads it against what the benchmark reps do.
 */
export function gapTo(rep: Averages, bench: Averages | null, k: StatKey): number | null {
  const a = rep[k];
  const b = bench?.[k];
  return a == null || b == null ? null : a - b;
}
