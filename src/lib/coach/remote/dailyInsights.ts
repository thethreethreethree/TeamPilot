import { computeAdoption, type AdoptionCall, type AdoptionHit, type TrackerScope } from "./adoption";
import { alertsFor, baselineFrom, MIN_BASELINE, type AlertKind, type Stats } from "./interactionAlerts";
import { STAT_KEYS, type StatKey, type StatRow } from "./teamStats";
import { MIN_SCORED, topPerformerIds } from "./teamNorms";

/**
 * Daily insights for managers (Gong gap C-CI-91: "daily insights on keyword trends, outliers, and top-performer
 * behaviors" / "see keyword trends and outliers daily in one place"). Pure: COUNTED from the record, never an AI
 * verdict, so no paid call. Three sections, each with its numbers, period and sample size, and a minimum sample below
 * which nothing is shown:
 *
 *   · Tracker trends — each live tracker's share of calls that mention it in the recent window (the last 1 or 7 days)
 *     against the BASE_DAYS before it, by message adoption's own rule (computeAdoption: only calls the tracker listened
 *     to, each on its current transcript). Shown only with MIN_RECENT_CALLS and MIN_BASE_CALLS on each side; the ones
 *     that moved most (in percentage points) first.
 *   · Unusual calls — the existing interaction alerts (interactionAlerts.ts: further out than 9 in 10 of this team's
 *     analyzed calls in view, no cut below MIN_BASELINE calls), applied to the recent window's calls.
 *   · Top performers against the rest — top performers by the ONE rule the product already has (teamNorms'
 *     topPerformerIds: the top quarter by average call score, at least MIN_SCORED scored calls each, at least two
 *     people), and how their calls' talk stats differ from everyone else's. A stat shows only with MIN_GROUP_CALLS
 *     measured calls on each side and at least MIN_REST_REPS people in the rest, so it is never one person's numbers.
 *     A difference is a fact about what they do, not a target.
 */
export const BASE_DAYS = 28;
export const MIN_RECENT_CALLS = 10;
export const MIN_BASE_CALLS = 20;
export const MIN_GROUP_CALLS = 10;
export const MIN_REST_REPS = 2;
export const TOP_TRACKERS = 5;
export const UNUSUAL_SHOWN = 20;
const DAY = 86_400_000;

export type InsightTracker = { id: string; name: string; listensSince: string; scope: TrackerScope };
export type TrackerTrend = { trackerId: string; name: string; recent: { calls: number; said: number; rate: number }; base: { calls: number; said: number; rate: number }; changePts: number };

export function trackerTrends(trackers: InsightTracker[], calls: AdoptionCall[], hitsByTracker: Map<string, AdoptionHit[]>, nowMs: number, recentDays: number) {
  const recentStart = nowMs - recentDays * DAY;
  const baseStart = recentStart - BASE_DAYS * DAY;
  const recentCalls = calls.filter((c) => Date.parse(c.startedAt) >= recentStart && Date.parse(c.startedAt) <= nowMs);
  const baseCalls = calls.filter((c) => Date.parse(c.startedAt) >= baseStart && Date.parse(c.startedAt) < recentStart);
  const shown: TrackerTrend[] = [];
  let withheld = 0;
  for (const t of trackers) {
    const hits = hitsByTracker.get(t.id) ?? [];
    const r = computeAdoption(t.listensSince, recentCalls, hits, t.scope);
    const b = computeAdoption(t.listensSince, baseCalls, hits, t.scope);
    if (r.calls < MIN_RECENT_CALLS || b.calls < MIN_BASE_CALLS || r.rate === null || b.rate === null) {
      withheld += 1;
      continue;
    }
    shown.push({ trackerId: t.id, name: t.name, recent: { calls: r.calls, said: r.said, rate: r.rate }, base: { calls: b.calls, said: b.said, rate: b.rate }, changePts: Math.round((r.rate - b.rate) * 1000) / 10 });
  }
  shown.sort((a, b) => Math.abs(b.changePts) - Math.abs(a.changePts) || a.name.localeCompare(b.name));
  return { trends: shown.filter((x) => x.changePts !== 0).slice(0, TOP_TRACKERS), unchanged: shown.filter((x) => x.changePts === 0).length, withheld, considered: trackers.length };
}

export type UnusualCall = { sessionId: string; repId: string; startedAt: string; kinds: AlertKind[] };

/** The interaction alerts on the recent window's calls, against every analyzed call in view (the team's own cut). */
export function unusualCalls(rows: Array<StatRow & { startedAt: string }>, nowMs: number, recentDays: number) {
  const latest = latestRows(rows);
  const statsOf = (r: StatRow): Stats => ({ talkRatio: r.talkRatioTime, longestMonologueMs: r.longestRepMonologueMs, interactivity: r.interactivity, patienceMs: r.patienceMs });
  const baseline = baselineFrom(latest.map(statsOf));
  const recentStart = nowMs - recentDays * DAY;
  const flagged = latest
    .filter((r) => Date.parse(r.startedAt) >= recentStart)
    .map((r) => ({ sessionId: r.sessionId, repId: r.repId, startedAt: r.startedAt, kinds: alertsFor(statsOf(r), baseline) }))
    .filter((c) => c.kinds.length > 0)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return { baselineCalls: latest.length, needed: Math.max(0, MIN_BASELINE - latest.length), calls: flagged.slice(0, UNUSUAL_SHOWN), more: Math.max(0, flagged.length - UNUSUAL_SHOWN) };
}

export type Behavior = { key: StatKey; top: number; rest: number; topCalls: number; restCalls: number; diff: number };

/** How the top performers' calls differ from everyone else's, stat by stat, each with its sample sizes. */
export function topPerformerBehaviors(rows: StatRow[], scores: Array<{ repId: string; total: number }>) {
  const latest = latestRows(rows);
  const withCalls = new Set(latest.map((r) => r.repId));
  const top = topPerformerIds(withCalls, scores);
  if (!top) return { topReps: 0, restReps: 0, behaviors: [] as Behavior[], reason: "not_enough_scored" as const };
  const restReps = [...withCalls].filter((r) => !top.has(r)).length;
  if (restReps < MIN_REST_REPS) return { topReps: top.size, restReps, behaviors: [] as Behavior[], reason: "not_enough_rest" as const };
  const behaviors: Behavior[] = [];
  for (const k of STAT_KEYS) {
    const vals = (inTop: boolean) => latest.filter((r) => top.has(r.repId) === inTop).map((r) => r[k]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const t = vals(true);
    const o = vals(false);
    if (t.length < MIN_GROUP_CALLS || o.length < MIN_GROUP_CALLS) continue;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const tm = mean(t);
    const om = mean(o);
    behaviors.push({ key: k, top: tm, rest: om, topCalls: t.length, restCalls: o.length, diff: tm - om });
  }
  // The biggest difference relative to the rest first (a stat's own unit can't be compared with another's).
  const rel = (b: Behavior) => Math.abs(b.diff) / Math.max(Math.abs(b.rest), 1e-9);
  behaviors.sort((a, b) => rel(b) - rel(a));
  return { topReps: top.size, restReps, behaviors, reason: null };
}

function latestRows<T extends StatRow>(rows: T[]): T[] {
  const latest = new Map<string, T>();
  for (const r of rows) {
    const had = latest.get(r.sessionId);
    if (!had || r.version > had.version) latest.set(r.sessionId, r);
  }
  return [...latest.values()];
}

export const TOP_RULE = `Top performers: the top quarter of reps by average call score in the last 30 days (at least ${MIN_SCORED} scored calls each, and at least two people), the same rule Team call stats uses.`;
