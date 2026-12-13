/**
 * Deal velocity against similar past deals (Gong gap C-DEAL-58: "Deal velocity changes get flagged when opportunities
 * slow down compared to similar historical deals"). THE RULE, stated so it can be checked:
 *   · similar = won deals with a known close day whose amount is within half to double this deal's amount; a deal with
 *     no amount is compared with every won deal;
 *   · each took (closed day − created day) days; with fewer than MIN_SIMILAR of them there is no comparison at all;
 *   · an OPEN deal is "slower than usual" when it has been open longer than 3 in 4 of them took (the 75th percentile,
 *     nearest rank). That is the whole threshold — no multiplier is invented.
 * It is a note beside the warnings, never a warning: it does not change the deal's level or the nightly record. Pure.
 */
export const MIN_SIMILAR = 5;
const DAY = 86_400_000;
type V = { id?: string; status: "open" | "won" | "lost"; amount: number | null; createdAt?: string | null; closedAt?: string | null };

export type Velocity = { slow: boolean; openDays: number; similar: number; p75: number; median: number } | null;

const days = (from: string, to: string) => Math.floor((Date.parse(to.slice(0, 10) + "T12:00:00Z") - Date.parse(from.slice(0, 10) + "T12:00:00Z")) / DAY);
const rank = (sorted: number[], q: number) => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;

export function dealVelocity(deal: V, all: V[], today: string): Velocity {
  if (deal.status !== "open" || !deal.createdAt) return null;
  const a = deal.amount;
  const priced = a !== null && Number.isFinite(a) && a > 0;
  const took = all
    .filter((d) => d.status === "won" && d.id !== deal.id && d.createdAt && d.closedAt)
    .filter((d) => !priced || (d.amount !== null && d.amount >= a! / 2 && d.amount <= a! * 2))
    .map((d) => days(d.createdAt!, d.closedAt!))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((x, y) => x - y);
  if (took.length < MIN_SIMILAR) return null;
  const openDays = days(deal.createdAt, today);
  const p75 = rank(took, 0.75);
  return { slow: openDays > p75, openDays, similar: took.length, p75, median: rank(took, 0.5) };
}
