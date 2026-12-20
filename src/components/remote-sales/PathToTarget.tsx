"use client";

import { DEFAULT_CATEGORY_LIST, shownCategory, type CategoryDef, type DealCategory } from "@/lib/coach/remote/revenue/dealCategory";
import Link from "next/link";
import type { RiskLevel } from "@/lib/coach/remote/dealRisk";
import { pathToTarget, type FDeal } from "@/lib/coach/remote/revenue/forecast";

/**
 * Path to target (Gong "Revenue Insights"; gap C-FCST-18), under the forecast board: for each target in view, what is
 * still needed and which deals closing this quarter would cover it — Commit first, then Best case, Pipeline and no
 * category — each with its warning, so a manager sees where the gap rests on a deal at risk. Read only: it names the
 * deals, it never changes a forecast (§3.3). Nothing shows when no target is set or it is already reached.
 */
const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const RISK_WORD: Partial<Record<RiskLevel, string>> = { at_risk: "At risk", watch: "Watch" };

export function PathToTarget({ deals, categories, categoryList = DEFAULT_CATEGORY_LIST, period, today, judge, who }: { deals: FDeal[]; categories: Record<string, string>; /** The company's own category names (0462), as the deal board shows them. */ categoryList?: CategoryDef[]; period: string; today: string; judge: (d: FDeal) => RiskLevel; who: Array<{ label: string; target: number | null; userId?: string }> }) {
  const paths = who.map((w) => ({ ...w, path: pathToTarget(deals, categories, period, w.target, today, w.userId) })).filter((w) => w.path);
  if (!paths.length) return null;
  return (
    <section aria-label="Path to target" className="space-y-1 rounded-lg border border-default bg-base/40 p-2 text-xs">
      <p className="font-semibold text-primary">Path to target for {period.replace("-", " ")}</p>
      {paths.map(({ label, path }) => {
        const p = path!;
        const atRisk = p.deals.filter((d) => judge(d.deal) === "at_risk");
        return (
          <details key={label} className="text-secondary">
            <summary className="cursor-pointer">
              <span className="text-primary">{label}:</span> {money(p.remaining)} still needed.{" "}
              {p.deals.length === 0
                ? "No priced deal closing this quarter."
                : p.short > 0
                  ? `All ${p.outOf} priced deal${p.outOf === 1 ? "" : "s"} closing this quarter would leave ${money(p.short)} short.`
                  : `${p.deals.length} deal${p.deals.length === 1 ? "" : "s"} would cover it.`}
              {atRisk.length > 0 && <span className="text-amber-700 dark:text-amber-300"> {atRisk.length} of them at risk.</span>}
            </summary>
            <ol className="ml-4 mt-1 list-decimal space-y-0.5">
              {p.deals.map(({ deal, amount, category }) => {
                const risk = RISK_WORD[judge(deal)];
                return (
                  <li key={deal.id ?? deal.name ?? String(amount)}>
                    {deal.id ? (
                      <Link href={`/dashboard/remote-sales/pipeline?p=${deal.id}`} className="text-brand hover:underline">{deal.name ?? "Unnamed deal"}</Link>
                    ) : (
                      <span>{deal.name ?? "Unnamed deal"}</span>
                    )}{" "}
                    <span className="tabular-nums text-primary">{money(amount)}</span>
                    <span className="text-muted"> · {category ? shownCategory(categoryList, { category: category as DealCategory, label: deal.forecastLabel })?.name ?? category : "No category"} · closes {String(deal.closeDate).slice(0, 10)}</span>
                    {risk && <span className={risk === "At risk" ? " text-amber-700 dark:text-amber-300" : " text-muted"}> · {risk}</span>}
                  </li>
                );
              })}
            </ol>
          </details>
        );
      })}
    </section>
  );
}
