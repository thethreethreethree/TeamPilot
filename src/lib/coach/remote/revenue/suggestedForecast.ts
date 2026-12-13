import type { RiskLevel } from "../dealRisk";
import { shareOf } from "./dealSplits";
import { metrics, periodRange, type FDeal } from "./forecast";
import { oddsFor, type OddsTable } from "./dealOdds";

/**
 * A suggested forecast (Gong gap C-FCST-21 "AI-powered forecast recommendations"). THE RULE, stated so it can be checked:
 *   · start from what is already closed won in the quarter (the person's share, as metrics());
 *   · add each open deal expected to close in the quarter, at its amount (their share) times how often this team's
 *     closed deals at that deal's warning level were won (dealOdds — the team's own record, smoothed);
 *   · deals marked Omitted are left out, as the board's coverage leaves them out; a deal with no amount adds nothing and
 *     is counted;
 *   · if any open deal's level has too little history, there is no suggestion at all — a number missing a deal would be
 *     low for a reason nobody can see. It says what is missing instead.
 * The won share assumes a deal won is won this quarter; the line under it says so. It is a reference beside the
 * person's own Commit, never filled in for them (§3.3). Pure.
 */
export type Suggestion =
  | { ready: true; amount: number; won: number; fromOpen: number; open: number; unpriced: number }
  | { ready: false; won: number; open: number; short: RiskLevel[] };

export function suggestedForecast(
  deals: FDeal[],
  categories: Record<string, string>,
  period: string,
  judge: (d: FDeal) => RiskLevel,
  table: OddsTable,
  userId?: string,
): Suggestion {
  const r = periodRange(period);
  const won = metrics(deals, period, userId).closedWon;
  let fromOpen = 0;
  let open = 0;
  let unpriced = 0;
  const short = new Set<RiskLevel>();
  for (const d of deals) {
    const close = d.closeDate?.slice(0, 10);
    if (d.status !== "open" || !close || close < r.start || close > r.end) continue;
    const share = userId ? shareOf(d, userId) : 1;
    if (!(share > 0) || (d.id && categories[d.id] === "omitted")) continue;
    open += 1;
    const level = judge(d);
    const odds = oddsFor(table, level);
    if (odds.pct === null) {
      short.add(level);
      continue;
    }
    if (d.amount === null || !Number.isFinite(d.amount)) {
      unpriced += 1;
      continue;
    }
    fromOpen += (d.amount * share * odds.pct) / 100;
  }
  if (short.size) return { ready: false, won, open, short: [...short].sort() };
  return { ready: true, amount: Math.round(won + fromOpen), won, fromOpen: Math.round(fromOpen), open, unpriced };
}
