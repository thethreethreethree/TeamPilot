"use client";

import { useState } from "react";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";
import { CATEGORY_WORD } from "@/lib/coach/remote/revenue/dealCategory";
import { pct, scenarioBuckets, scenarios, SCENARIO_BUCKETS, type ScenarioBucket } from "@/lib/coach/remote/revenue/forecastScenarios";

/**
 * Forecast scenarios (Gong gap C-FCST-12), under the forecast board: what the quarter lands at if only the Commit deals
 * close (Low), if the Best case deals close too (High), and at the percent of each category the person types (What if).
 * Nothing typed here is stored or submitted — it is a planning view beside the person's own Commit (§3.3).
 */
const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const WORD: Record<ScenarioBucket, string> = { commit: CATEGORY_WORD.commit, best_case: CATEGORY_WORD.best_case, pipeline: CATEGORY_WORD.pipeline, none: "Not categorized" };
const START: Record<ScenarioBucket, number> = { commit: 100, best_case: 0, pipeline: 0, none: 0 };

export function ForecastScenarios({ deals, categories, period, who }: { deals: FDeal[]; categories: Record<string, string>; period: string; who: Array<{ label: string; userId?: string; target: number | null }> }) {
  const [whatIf, setWhatIf] = useState<Record<ScenarioBucket, number>>(START);
  if (!who.length) return null;
  const rows = who.map((w) => ({ w, s: scenarioBuckets(deals, categories, period, w.userId) }));
  return (
    <section aria-label="Forecast scenarios" className="space-y-1.5 rounded-lg border border-default bg-base/40 p-2 text-xs">
      <p className="font-semibold text-primary">Scenarios for {period.replace("-", " ")}</p>
      <div className="flex flex-wrap items-center gap-2 text-secondary">
        <span>What if this share of each closes:</span>
        {SCENARIO_BUCKETS.map((b) => (
          <label key={b} className="flex items-center gap-1">
            {WORD[b]}
            <input
              type="number"
              min={0}
              max={100}
              step={5}
              value={whatIf[b]}
              onChange={(e) => setWhatIf((v) => ({ ...v, [b]: pct(e.target.value) }))}
              className="w-14 rounded border border-default bg-surface px-1 py-0.5 text-right tabular-nums text-primary"
              aria-label={`${WORD[b]} percent`}
            />
            %
          </label>
        ))}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="text-[10px] uppercase text-muted">
            <th className="px-1 py-0.5 font-medium">Who</th>
            <th className="px-1 py-0.5 text-right font-medium">Low (Commit only)</th>
            <th className="px-1 py-0.5 text-right font-medium">High (plus Best case)</th>
            <th className="px-1 py-0.5 text-right font-medium">What if</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ w, s }) => {
            const x = scenarios(s, whatIf);
            const vs = (n: number) => (w.target ? <span className="block text-[10px] text-muted">{Math.round((n / w.target) * 100)}% of target</span> : null);
            const unpriced = SCENARIO_BUCKETS.reduce((t, b) => t + s.buckets[b].unpriced, 0);
            return (
              <tr key={w.label} className="border-t border-default text-secondary">
                <td className="px-1 py-1 text-primary">
                  {w.label}
                  {unpriced ? <span className="block text-[10px] text-muted">{unpriced} open deal{unpriced === 1 ? "" : "s"} with no amount add nothing</span> : null}
                </td>
                <td className="px-1 py-1 text-right tabular-nums">{money(x.low)}{vs(x.low)}</td>
                <td className="px-1 py-1 text-right tabular-nums">{money(x.high)}{vs(x.high)}</td>
                <td className="px-1 py-1 text-right font-semibold tabular-nums text-primary">{money(x.whatIf)}{vs(x.whatIf)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] text-muted">
        Each starts from closed won this quarter and adds open deals closing this quarter by their category. Deals marked Omitted are left out. Nothing here is saved or submitted.
      </p>
    </section>
  );
}
