import { shareOf } from "./dealSplits";
import { metrics, periodRange, type FDeal } from "./forecast";

/**
 * Forecast scenarios (Gong gap C-FCST-12 "scenario planning": "Best case: all Commit deals close, and 80 percent of
 * Upside deals close... Worst case: only 50 percent of Commit deals close"). THE RULE, stated so it can be checked:
 *   · start from what is already closed won in the quarter (the person's share, as metrics());
 *   · split the open deals expected to close in the quarter by their forecast category — Commit, Best case, Pipeline,
 *     and not yet categorized — at their amount (their share); Omitted deals are out, as everywhere on the board;
 *   · Low = closed won + every Commit deal; High = Low + every Best case deal. Neither uses an invented rate;
 *   · "What if" applies the percent the person types to each bucket (0..100, nothing stored, nothing submitted).
 * A deal with no amount adds nothing and is counted, so the person knows the number is short. Pure.
 */
export const SCENARIO_BUCKETS = ["commit", "best_case", "pipeline", "none"] as const;
export type ScenarioBucket = (typeof SCENARIO_BUCKETS)[number];
export type Buckets = Record<ScenarioBucket, { amount: number; count: number; unpriced: number }>;

export function scenarioBuckets(deals: FDeal[], categories: Record<string, string>, period: string, userId?: string): { won: number; buckets: Buckets } {
  const r = periodRange(period);
  const buckets = Object.fromEntries(SCENARIO_BUCKETS.map((b) => [b, { amount: 0, count: 0, unpriced: 0 }])) as Buckets;
  for (const d of deals) {
    const close = d.closeDate?.slice(0, 10);
    if (d.status !== "open" || !close || close < r.start || close > r.end) continue;
    const share = userId ? shareOf(d, userId) : 1;
    if (!(share > 0)) continue;
    const c = d.id ? categories[d.id] : undefined;
    if (c === "omitted") continue;
    const b: ScenarioBucket = c === "commit" || c === "best_case" || c === "pipeline" ? c : "none";
    buckets[b].count += 1;
    if (d.amount === null || !Number.isFinite(d.amount)) buckets[b].unpriced += 1;
    else buckets[b].amount += d.amount * share;
  }
  return { won: metrics(deals, period, userId).closedWon, buckets };
}

/** Percent clamped to 0..100; anything unreadable is 0. */
export const pct = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
};

export function scenarios(s: { won: number; buckets: Buckets }, whatIf: Record<ScenarioBucket, number>) {
  const low = s.won + s.buckets.commit.amount;
  const high = low + s.buckets.best_case.amount;
  const what = s.won + SCENARIO_BUCKETS.reduce((t, b) => t + (s.buckets[b].amount * pct(whatIf[b])) / 100, 0);
  return { low: Math.round(low), high: Math.round(high), whatIf: Math.round(what) };
}
