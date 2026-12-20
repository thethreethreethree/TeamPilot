import { metrics, periodRange, pipelineCreated, shiftPeriod, type FDeal } from "./forecast";
import { shareOf } from "./dealSplits";

/**
 * Quarter in review (Gong gap C-DASH-06, "board and executive reporting: deliver accurate, defensible numbers to
 * leadership", a "common executive view of the business"). The forecast board already says where this quarter stands;
 * what a leadership or board review asks next is how it compares: with the quarter before, and with the same quarter a
 * year ago. This builds that comparison from the deals the board already holds, with every number stated by its rule:
 *
 *   · Closed won and deals won: metrics() — the board's own figures, never a second copy of its rule (§2.2).
 *   · Win rate: deals won ÷ (won + lost) that closed in the quarter, by count. Shown from WIN_RATE_MIN closed deals, the
 *     bar the coaching win rate uses, so a rate is never read off two deals.
 *   · Average won deal: closed won ÷ the won deals that carry an amount (an unpriced win is counted, not averaged in).
 *   · Sales cycle: the median days from a won deal's opening to its close, for won deals with both dates.
 *   · Pipeline created: pipelineCreated() — deals opened in the quarter, whatever became of them.
 *
 * A person's numbers are their share of each deal, as everywhere on the board (shareOf; 0394 splits). Pure.
 */
export const WIN_RATE_MIN = 5;

export type QuarterNumbers = {
  period: string;
  closedWon: number;
  wonCount: number;
  lostCount: number;
  /** null below WIN_RATE_MIN closed deals. */
  winRate: number | null;
  /** null with no priced win. */
  avgWon: number | null;
  /** Median days, null with no won deal that has both dates. */
  cycleDays: number | null;
  created: number;
  createdCount: number;
  /** true for the quarter still running on `today`: its figures are so far, not final. */
  inProgress: boolean;
};

const inRange = (d: string | null | undefined, r: { start: string; end: string }) => !!d && d.slice(0, 10) >= r.start && d.slice(0, 10) <= r.end;
const DAY = 86_400_000;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function quarterNumbers(deals: FDeal[], period: string, today: string, repId?: string): QuarterNumbers {
  const r = periodRange(period);
  const mine = deals.filter((d) => (repId ? shareOf(d, repId) > 0 : true));
  const closedIn = (d: FDeal) => inRange(d.closedOn ?? d.closedAt, r);
  const won = mine.filter((d) => d.status === "won" && closedIn(d));
  const lost = mine.filter((d) => d.status === "lost" && closedIn(d));
  const m = metrics(deals, period, repId);
  const pricedWins = won.filter((d) => d.amount !== null).length;
  const cycles: number[] = [];
  for (const d of won) {
    const close = d.closedOn ?? d.closedAt;
    // Both ends are company-local days when the API gave them (review 2026-12-20), so a cycle isn't a day off.
    const opened = d.createdOn ?? d.createdAt;
    if (!opened || !close) continue;
    const days = (Date.parse(close.slice(0, 10)) - Date.parse(opened.slice(0, 10))) / DAY;
    if (Number.isFinite(days) && days >= 0) cycles.push(days);
  }
  const closed = won.length + lost.length;
  const c = pipelineCreated(deals, period, repId);
  return {
    period,
    closedWon: m.closedWon,
    wonCount: m.closedWonCount,
    lostCount: lost.length,
    winRate: closed >= WIN_RATE_MIN ? won.length / closed : null,
    avgWon: pricedWins ? m.closedWon / pricedWins : null,
    cycleDays: median(cycles),
    created: c.amount,
    createdCount: c.count,
    inProgress: today >= r.start && today <= r.end,
  };
}

/** This quarter, the one before, and the same quarter a year earlier. */
export function quarterReview(deals: FDeal[], period: string, today: string, repId?: string): { now: QuarterNumbers; prev: QuarterNumbers; yearAgo: QuarterNumbers } {
  return {
    now: quarterNumbers(deals, period, today, repId),
    prev: quarterNumbers(deals, shiftPeriod(period, -1), today, repId),
    yearAgo: quarterNumbers(deals, shiftPeriod(period, -4), today, repId),
  };
}

/**
 * The change from `before` to `now`, as a percent of `before`; null when either side is unknown or `before` is 0 (a
 * rise from nothing has no percent). For win rate the caller passes points instead (`points: true`): the difference in
 * percentage points, since a percent of a percent misleads.
 */
export function change(now: number | null, before: number | null, points = false): number | null {
  if (now === null || before === null) return null;
  if (points) return Math.round((now - before) * 100);
  if (before === 0) return null;
  return Math.round(((now - before) / before) * 100);
}
