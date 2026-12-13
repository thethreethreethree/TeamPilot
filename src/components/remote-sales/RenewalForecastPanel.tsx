"use client";

import type { FDeal } from "@/lib/coach/remote/revenue/forecast";
import { renewalForecast } from "@/lib/coach/remote/revenue/renewalForecast";

/**
 * Renewals in the quarter on the forecast board (Gong gap C-FCST-17): what renewed, what churned, what is still open,
 * and the retention rate so far and at most. Shown only once some deal on the board is typed as a renewal.
 */
const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);

export function RenewalForecastPanel({ deals, period, today }: { deals: FDeal[]; period: string; today: string }) {
  if (!deals.some((d) => d.dealType === "renewal")) return null;
  const f = renewalForecast(deals, period, today);
  const label = period.replace("-", " ");
  return (
    <div aria-label="Renewals this quarter" className="space-y-1.5 rounded-lg border border-default p-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Renewals in {label}</p>
      {f.due === 0 ? (
        <p className="text-xs text-secondary">No renewal closes in {label}.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
            <div><dt className="text-muted">Due</dt><dd className="font-semibold tabular-nums text-primary">{f.due}</dd></div>
            <div><dt className="text-muted">Renewed</dt><dd className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{money(f.renewed.amount)}<span className="block text-[10px] font-normal text-muted">{f.renewed.count} deal{f.renewed.count === 1 ? "" : "s"}</span></dd></div>
            <div><dt className="text-muted">Churned</dt><dd className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{money(f.churned.amount)}<span className="block text-[10px] font-normal text-muted">{f.churned.count} deal{f.churned.count === 1 ? "" : "s"}</span></dd></div>
            <div><dt className="text-muted">Still open</dt><dd className="font-semibold tabular-nums text-primary">{money(f.open.amount)}<span className="block text-[10px] font-normal text-muted">{f.open.count} deal{f.open.count === 1 ? "" : "s"}{f.overdue ? `, ${f.overdue} past close date` : ""}</span></dd></div>
            <div>
              <dt className="text-muted" title="Renewed ÷ (renewed + churned), by amount, of the renewals already decided">Retention so far</dt>
              <dd className="font-semibold tabular-nums text-primary">{pct(f.retentionSoFar)}<span className="block text-[10px] font-normal text-muted" title="If every open renewal renews">at most {pct(f.retentionAtMost)}</span></dd>
            </div>
          </dl>
          {f.unpriced > 0 && <p className="text-[11px] text-muted">{f.unpriced} renewal{f.unpriced === 1 ? " has" : "s have"} no amount, so {f.unpriced === 1 ? "it's" : "they're"} in the counts but not the totals.</p>}
        </>
      )}
      <p className="text-[10px] text-muted">Renewals are deals typed Renewal. Decided ones count in the quarter they closed; open ones by their close date. Whole deals, on the deals this board shows.</p>
    </div>
  );
}
