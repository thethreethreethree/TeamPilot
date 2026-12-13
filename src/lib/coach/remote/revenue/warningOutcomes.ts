import { RISK_WORDS, type RiskReason } from "../dealRisk";

/**
 * How each deal warning turned out (gap C-DEAL-28; Gong "optimize warnings" from won/lost data). For every deal that
 * closed, the warnings it carried on any night while open (deal_warning_snapshots, 0382 — dealRisk's verdict that
 * night). Per warning: how often deals that carried it were won, against deals that never did. A consequence, not an
 * opinion (§3.5): a warning whose deals win as often as the rest is not warning of anything.
 * Below MIN_SAMPLE closed deals on either side the rate is null and said so (§3.4: no claim the record can't support).
 * Nothing tunes a limit by itself: the manager reads this beside the limits and decides (§3.3). Pure.
 */
export const MIN_SAMPLE = 5;

export type WarningOutcome = { reason: RiskReason; carried: number; carriedWon: number; others: number; othersWon: number; carriedRate: number | null; othersRate: number | null };

export function warningOutcomes(closed: Array<{ id: string; status: "won" | "lost" }>, snapshots: Array<{ prospect_id: string; reasons: string[] }>): { deals: number; won: number; rows: WarningOutcome[] } {
  const carriedBy = new Map<string, Set<string>>();
  for (const s of snapshots) {
    const set = carriedBy.get(s.prospect_id) ?? new Set<string>();
    for (const r of s.reasons) set.add(r);
    carriedBy.set(s.prospect_id, set);
  }
  // Only deals the nightly record saw: a deal closed before the job ran has no history to split by.
  const seen = closed.filter((d) => carriedBy.has(d.id));
  const reasons = Object.keys(RISK_WORDS) as RiskReason[];
  const rows = reasons.map((reason): WarningOutcome => {
    const yes = seen.filter((d) => carriedBy.get(d.id)!.has(reason));
    const no = seen.filter((d) => !carriedBy.get(d.id)!.has(reason));
    const won = (xs: typeof seen) => xs.filter((d) => d.status === "won").length;
    const rate = (xs: typeof seen) => (xs.length >= MIN_SAMPLE ? won(xs) / xs.length : null);
    return { reason, carried: yes.length, carriedWon: won(yes), others: no.length, othersWon: won(no), carriedRate: rate(yes), othersRate: rate(no) };
  });
  return { deals: seen.length, won: seen.filter((d) => d.status === "won").length, rows: rows.filter((r) => r.carried > 0) };
}
