import { toCsv } from "@/lib/export/toCsv";
import { dayInZone } from "./trackers";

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
  // C-CI-64 (0502): talking speed, words per minute; null on calls stored before 0502 and skipped by every average.
  repWpm: number | null;
};
export const STAT_KEYS = ["talkRatioTime", "longestRepMonologueMs", "longestCustomerStoryMs", "interactivity", "patienceMs", "repQuestionsPerHour", "repWpm"] as const;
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

/**
 * The first day of the week an instant falls in (the company's week start), as YYYY-MM-DD, in the company's time zone (review 2026-12-13: a Sunday evening
 * call in New York is Monday in UTC and landed in the next week). UTC when the zone is unknown.
 */
export function weekOf(iso: string, timeZone = "UTC", weekStart = 1): string {
  const day = dayInZone(Date.parse(iso), timeZone);
  const d = new Date(`${day}T00:00:00Z`);
  // The company's first day of the week (companies.workweek_start, 0 = Sunday … 6; Monday by default — review
  // 2026-12-13: a Sunday-start company got Monday weeks). Anything else falls back to Monday.
  const start = Number.isInteger(weekStart) && weekStart >= 0 && weekStart <= 6 ? weekStart : 1;
  const back = (d.getUTCDay() - start + 7) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

/** `from`: set on the first week when the period starts after its Monday, so a part week is read as one. */
export type WeekStats = Averages & { week: string; from?: string };

/**
 * C-CI-73 (Gong "rep stats trends over time"): the same averages, week by week (weeks start Monday, in the company time zone `timeZone`), from the week
 * of `since` to the week of `now`. One stats row per call, its latest version, as teamCallStats. A week with no calls is
 * kept, with calls 0 and every stat null, so a quiet week shows as a gap rather than vanishing. `repId` narrows to one
 * rep; without it, the whole team. Pure.
 */
export function weeklyCallStats(rows: Array<StatRow & { startedAt: string }>, since: string, now: string, repId?: string, timeZone = "UTC", weekStart = 1): WeekStats[] {
  const latest = new Map<string, StatRow & { startedAt: string }>();
  for (const r of rows) {
    if (repId && r.repId !== repId) continue;
    const had = latest.get(r.sessionId);
    if (!had || r.version > had.version) latest.set(r.sessionId, r);
  }
  const byWeek = new Map<string, StatRow[]>();
  for (const c of latest.values()) {
    const w = weekOf(c.startedAt, timeZone, weekStart);
    byWeek.set(w, [...(byWeek.get(w) ?? []), c]);
  }
  const out: WeekStats[] = [];
  const last = weekOf(now, timeZone, weekStart);
  const first = weekOf(since, timeZone, weekStart);
  const sinceDay = dayInZone(Date.parse(since), timeZone);
  for (let w = first; w <= last; w = new Date(Date.parse(`${w}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)) {
    out.push({ week: w, ...(w === first && sinceDay !== w ? { from: sinceDay } : {}), ...average(byWeek.get(w) ?? []) });
  }
  return out;
}

/**
 * C-CI-71 (Gong "stats export"): what Team call stats shows, as CSV — the period rows (team, benchmark when on, each
 * rep), then each one's weeks. Plain units a spreadsheet can sum: talk ratio in percent, times in seconds. A stat that
 * couldn't be measured is an empty cell, never 0. Cells go through toCsv (formula-safe). Pure.
 */
export function teamStatsCsv(d: { reps: RepStats[]; team: Averages; benchmark?: Averages | null; weeks?: WeekStats[]; repWeeks?: Record<string, WeekStats[]> }): string {
  const round = (x: number | null, k = 1) => (x == null ? null : Math.round(x * k * 10) / 10);
  const line = (who: string, week: string, a: Averages) => ({
    who, week, calls: a.calls,
    talk_ratio_pct: round(a.talkRatioTime, 100),
    longest_monologue_s: round(a.longestRepMonologueMs, 1 / 1000),
    longest_customer_story_s: round(a.longestCustomerStoryMs, 1 / 1000),
    patience_s: round(a.patienceMs, 1 / 1000),
    questions_per_hour: round(a.repQuestionsPerHour),
    words_per_minute: a.repWpm == null ? null : Math.round(a.repWpm),
    interactivity: round(a.interactivity),
  });
  const rows = [
    line("Team", "whole period", d.team),
    ...(d.benchmark ? [line("Benchmark", "whole period", d.benchmark)] : []),
    ...d.reps.map((r) => line(r.name, "whole period", r)),
    ...(d.weeks ?? []).map((w) => line("Team", w.from ?? w.week, w)),
    ...d.reps.flatMap((r) => (d.repWeeks?.[r.repId] ?? []).map((w) => line(r.name, w.from ?? w.week, w))),
  ];
  return toCsv(rows, ["who", "week", "calls", "talk_ratio_pct", "longest_monologue_s", "longest_customer_story_s", "patience_s", "questions_per_hour", "interactivity", "words_per_minute"]);
}
