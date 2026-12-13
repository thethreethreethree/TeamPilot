import type { RiskLevel } from "../dealRisk";

/**
 * How deals like this one end (0480; Gong gap C-ENG-28 "AI lead scoring"). THE RULE, stated so it can be checked:
 *   · history is the closed deals (won or lost) the reader can see, each with the last warning level it read on the
 *     nightly record before it closed (At risk, Watch, OK — dealRisk's own verdict, stored by the nightly job);
 *   · an open deal's chance is the share of closed deals at its current level that were won, smoothed by one win and
 *     one loss so a small count never reads as a certainty: (won + 1) / (closed + 2);
 *   · nothing is said until there is enough history: MIN_CLOSED closed deals overall, and MIN_AT_LEVEL at that level.
 *     Before that the answer is "not enough history yet", with the count so far — never a made-up number.
 * No fixed weights and no model: the number is this team's own record, and it changes as their deals close.
 */
export const MIN_CLOSED = 10;
export const MIN_AT_LEVEL = 5;
export const LEVELS: RiskLevel[] = ["at_risk", "watch", "ok"];

export type OddsTable = { closed: number; byLevel: Record<RiskLevel, { won: number; lost: number }> };
export type Odds = { pct: number; won: number; closed: number } | { pct: null; closed: number; atLevel: number };

/** Closed deals and each one's last nightly level → the table. A deal with no record, or not closed, is left out. Pure. */
export function oddsTable(deals: Array<{ id: string; status: string }>, last: Array<{ prospect_id: string; level: string }>): OddsTable {
  const levelOf = new Map(last.map((l) => [String(l.prospect_id), l.level]));
  const byLevel: OddsTable["byLevel"] = { at_risk: { won: 0, lost: 0 }, watch: { won: 0, lost: 0 }, ok: { won: 0, lost: 0 } };
  let closed = 0;
  for (const d of deals) {
    if (d.status !== "won" && d.status !== "lost") continue;
    const level = levelOf.get(String(d.id)) as RiskLevel | undefined;
    if (!level || !LEVELS.includes(level)) continue;
    byLevel[level][d.status === "won" ? "won" : "lost"] += 1;
    closed += 1;
  }
  return { closed, byLevel };
}

/** A deal's chance at its level, or "not enough history" with the counts. Pure. */
export function oddsFor(t: OddsTable, level: RiskLevel): Odds {
  const b = t.byLevel[level];
  const atLevel = b.won + b.lost;
  if (t.closed < MIN_CLOSED || atLevel < MIN_AT_LEVEL) return { pct: null, closed: t.closed, atLevel };
  return { pct: Math.round((100 * (b.won + 1)) / (atLevel + 2)), won: b.won, closed: atLevel };
}

/**
 * A deal's expected value (Gong data-driven prioritisation; gap C-DEAL-55): its amount × how often this team's closed
 * deals at its warning level were won (oddsFor). Null without an amount or without enough closed deals to say — never
 * a guessed rate. Pure.
 */
export function expectedValue(amount: number | null, odds: Odds): number | null {
  return amount === null || odds.pct === null ? null : (amount * odds.pct) / 100;
}

export const LEVEL_WORD: Record<RiskLevel, string> = { at_risk: "At risk", watch: "Watch", ok: "no warnings" };

/** The sentence under the deal's warnings. Pure. */
export function oddsSentence(o: Odds, level: RiskLevel): string {
  if (o.pct === null) {
    return `Not enough closed deals yet to say how deals like this end — it needs ${MIN_CLOSED} closed deals on the nightly record (${o.closed} so far) and ${MIN_AT_LEVEL} that last read ${LEVEL_WORD[level]} (${o.atLevel} so far).`;
  }
  return `About ${o.pct}% likely to be won: of ${o.closed} closed deals that last read ${LEVEL_WORD[level]}, ${o.won} ${o.won === 1 ? "was" : "were"} won.`;
}
