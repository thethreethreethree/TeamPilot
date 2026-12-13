import { lastContactAt } from "@/lib/coach/remote/dealRisk";

/**
 * Account penetration (Gong gap C-DASH-15): of the accounts on screen, what share we are actually working. Pure, from
 * the accounts list's own fields — no extra read:
 *  - contacted in 90 days: a call or a logged customer reply/meeting in the last 90 days (dealRisk lastContactAt, the
 *    same contact rule as the list's quiet filter);
 *  - with an open deal: openDeals > 0;
 *  - more than one contact: contacts >= 2 (not relying on one person);
 *  - customers: at least one won deal.
 * A share is shown only with its count ("12 of 40"), so a small list never reads as a big percentage on its own.
 */
export type CoverageInput = { openDeals: number; wonDeals: number; contacts: number; lastCallAt: string | null; lastReplyAt?: string | null };
export type CoverageRow = { key: "contacted" | "open" | "multi" | "customers"; label: string; count: number; pct: number };

const DAY_MS = 86_400_000;

export function accountCoverage(rows: CoverageInput[], now = Date.now()): { total: number; rows: CoverageRow[] } {
  const total = rows.length;
  const count = (f: (r: CoverageInput) => boolean) => rows.filter(f).length;
  const row = (key: CoverageRow["key"], label: string, n: number): CoverageRow => ({ key, label, count: n, pct: total ? Math.round((n / total) * 100) : 0 });
  return {
    total,
    rows: [
      row("contacted", "Contacted in the last 90 days", count((r) => {
        const last = lastContactAt({ lastCallAt: r.lastCallAt, lastReplyAt: r.lastReplyAt ?? null });
        return !!last && now - Date.parse(last) <= 90 * DAY_MS;
      })),
      row("open", "With an open deal", count((r) => r.openDeals > 0)),
      row("multi", "More than one contact", count((r) => r.contacts >= 2)),
      row("customers", "Customers (a won deal)", count((r) => r.wonDeals > 0)),
    ],
  };
}
