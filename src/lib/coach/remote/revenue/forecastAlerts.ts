import { coverage, metrics, pace, type FDeal } from "./forecast";
import { renewalForecast } from "./renewalForecast";

/**
 * Forecast alerts (gap C-FCST-23; Gong's Forecast AI alerts: "renewals pacing behind", "pipeline needed"). Each alert
 * is a fact the board already computes, raised when it crosses a plain line — never a model, never a guess:
 *  - behind_pace: won so far is short of a straight line to the target (pace()) by at least PACE_SLACK of the target,
 *    from day MIN_DAY of the quarter on (the first days are always "behind");
 *  - pipeline_short: the open pipeline closing this quarter (coverage(), Omitted left out) is less than what is still
 *    needed to the target — the amount of pipeline still needed is said;
 *  - renewals_overdue: renewals in the quarter past their close date and still open (renewalForecast()).
 * No target = no pace or pipeline alert (said by the board as "no target"). Pure.
 */
export const PACE_SLACK = 0.05;
export const MIN_DAY = 14;

export type ForecastAlert =
  | { kind: "behind_pace"; userId: string; behind: number; expected: number }
  | { kind: "pipeline_short"; userId: string; remaining: number; open: number; needed: number }
  | { kind: "renewals_overdue"; count: number };

export function forecastAlerts(args: {
  deals: FDeal[];
  categories: Record<string, string>;
  period: string;
  today: string;
  people: string[];
  targetOf: (userId: string) => number | null;
}): ForecastAlert[] {
  const out: ForecastAlert[] = [];
  for (const u of args.people) {
    const t = args.targetOf(u);
    if (!t) continue;
    const pc = pace(metrics(args.deals, args.period, u).closedWon, t, args.period, args.today);
    if (pc && pc.dayOf >= MIN_DAY && pc.dayOf < pc.days && -pc.gap >= PACE_SLACK * t) out.push({ kind: "behind_pace", userId: u, behind: -pc.gap, expected: pc.expected });
    const c = coverage(args.deals, args.categories, args.period, t, args.today, u);
    if (c && !c.reached && c.open < c.remaining) out.push({ kind: "pipeline_short", userId: u, remaining: c.remaining, open: c.open, needed: c.remaining - c.open });
  }
  const r = renewalForecast(args.deals, args.period, args.today);
  if (r.overdue > 0) out.push({ kind: "renewals_overdue", count: r.overdue });
  return out;
}
