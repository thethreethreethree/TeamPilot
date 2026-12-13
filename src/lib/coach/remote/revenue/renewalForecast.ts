import { periodRange, type FDeal } from "./forecast";

/**
 * Renewal and retention forecast for a quarter (Gong gap C-FCST-17). THE RULE, stated so it can be checked:
 *   · a renewal is a deal whose type is "renewal" (0476);
 *   · a renewal belongs to the quarter it closed in (won or lost, by when it closed — as Closed won counts) or, while
 *     open, the quarter it is expected to close in (its close date);
 *   · renewed = won; churned = lost; still open = open and closing in the quarter, with those already past their close
 *     date counted as overdue;
 *   · retention so far = renewed amount ÷ (renewed + churned amount), of the renewals already decided; at most = (renewed
 *     + still open) ÷ everything due, if every open renewal renews. Both null when there's nothing to divide.
 * Amounts are whole deals (not split shares) — this is the team's book, not a person's number. Unpriced deals count in
 * the counts but not the amounts, and are reported so a gap never hides.
 */
export type RenewalForecast = {
  due: number; renewed: Bucket; churned: Bucket; open: Bucket; overdue: number; unpriced: number;
  retentionSoFar: number | null; retentionAtMost: number | null;
};
type Bucket = { count: number; amount: number };

const inRange = (d: string | null | undefined, r: { start: string; end: string }) => !!d && d.slice(0, 10) >= r.start && d.slice(0, 10) <= r.end;

export function renewalForecast(deals: FDeal[], period: string, today: string): RenewalForecast {
  const r = periodRange(period);
  const mine = deals.filter((d) => d.dealType === "renewal" && (d.status === "open" ? inRange(d.closeDate, r) : inRange(d.closedOn ?? d.closedAt, r)));
  const bucket = (xs: FDeal[]): Bucket => ({ count: xs.length, amount: xs.reduce((s, d) => s + (d.amount ?? 0), 0) });
  const renewed = bucket(mine.filter((d) => d.status === "won"));
  const churned = bucket(mine.filter((d) => d.status === "lost"));
  const openDeals = mine.filter((d) => d.status === "open");
  const open = bucket(openDeals);
  const decided = renewed.amount + churned.amount;
  const all = decided + open.amount;
  return {
    due: mine.length,
    renewed,
    churned,
    open,
    overdue: openDeals.filter((d) => !!d.closeDate && d.closeDate.slice(0, 10) < today).length,
    unpriced: mine.filter((d) => d.amount === null).length,
    retentionSoFar: decided > 0 ? renewed.amount / decided : null,
    retentionAtMost: all > 0 ? (renewed.amount + open.amount) / all : null,
  };
}
