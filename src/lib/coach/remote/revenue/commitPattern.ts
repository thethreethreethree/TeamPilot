import { metrics, shiftPeriod, standingAtEnd, type FDeal, type Submission } from "./forecast";

/**
 * A Commit that keeps landing on the same side (Gong gap C-FCST-28, sandbagging / hero-commit detection). THE RULE,
 * stated so it can be checked:
 *   · for each of the QUARTERS finished quarters before the one in view, a person's Commit is the one standing when it
 *     ended (standingAtEnd, as the board's Last quarter column reads it) and the result is what they closed won in it (their share);
 *   · that quarter ran LOW (closed well above the Commit: Commit under 85% of it — sandbagging) or HIGH (Commit over 115%
 *     of it, including a Commit with nothing closed — a hero commit); 85–115% is on target, the board's own green band;
 *   · a pattern is MIN_QUARTERS or more such quarters on the same side and none on the other. One quarter is noise, and
 *     a mixed record is not a habit; either way nothing is said.
 * It reads the person's own record and says what it shows; it never judges why.
 */
export const QUARTERS = 4;
export const MIN_QUARTERS = 3;

export type QuarterCall = { period: string; commit: number; won: number; side: "low" | "high" | "on" };
export type CommitPattern = { side: "low" | "high"; quarters: QuarterCall[] } | null;

export function quarterCalls(subs: Submission[], deals: FDeal[], userId: string, period: string): QuarterCall[] {
  const out: QuarterCall[] = [];
  for (let k = 1; k <= QUARTERS; k++) {
    const q = shiftPeriod(period, -k);
    const c = standingAtEnd(subs, userId, q, "commit");
    if (!c) continue;
    const won = metrics(deals, q, userId).closedWon;
    if (!(c.amount > 0) && !(won > 0)) continue; // nothing called and nothing closed: no reading
    const side = won > 0 ? (c.amount / won < 0.85 ? "low" : c.amount / won > 1.15 ? "high" : "on") : "high";
    out.push({ period: q, commit: c.amount, won, side });
  }
  return out;
}

export function commitPattern(calls: QuarterCall[]): CommitPattern {
  const low = calls.filter((c) => c.side === "low");
  const high = calls.filter((c) => c.side === "high");
  if (low.length >= MIN_QUARTERS && high.length === 0) return { side: "low", quarters: low };
  if (high.length >= MIN_QUARTERS && low.length === 0) return { side: "high", quarters: high };
  return null;
}

/** The words on the board: what the record shows, quarter by quarter. Pure. */
export function patternWords(p: NonNullable<CommitPattern>, of: number): { label: string; detail: string } {
  const each = p.quarters.map((q) => `${q.period.replace("-", " ")}: Commit ${Math.round(q.commit).toLocaleString()} vs ${Math.round(q.won).toLocaleString()} won`).join("; ");
  return p.side === "low"
    ? { label: "Commit runs low", detail: `Closed well above the Commit in ${p.quarters.length} of the last ${of} quarters with a Commit (${each}).` }
    : { label: "Commit runs high", detail: `Closed well below the Commit in ${p.quarters.length} of the last ${of} quarters with a Commit (${each}).` };
}
