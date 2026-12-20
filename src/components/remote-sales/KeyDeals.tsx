"use client";

import { DEFAULT_CATEGORY_LIST, shownCategory, type CategoryDef, type DealCategory } from "@/lib/coach/remote/revenue/dealCategory";
import Link from "next/link";
import type { RiskLevel } from "@/lib/coach/remote/dealRisk";
import { keyDeals, type FDeal } from "@/lib/coach/remote/revenue/forecast";

/**
 * Key deals (Gong forecast "Key deals"; gap C-FCST-22), under the forecast board: the quarter's largest open deals, with
 * who owns each, its forecast category, close date and warning — the short list a leader reviews in a forecast call. Read
 * only (§3.3): it names the deals; the forecast stays the people's call. Nothing shows when no priced deal closes in the
 * quarter.
 */
const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const RISK_WORD: Partial<Record<RiskLevel, string>> = { at_risk: "At risk", watch: "Watch" };

export function KeyDeals({ deals, categories, categoryList = DEFAULT_CATEGORY_LIST, period, today, judge, nameOf }: { deals: FDeal[]; categories: Record<string, string>; /** The company's own category names (0462), as the deal board shows them. */ categoryList?: CategoryDef[]; period: string; today: string; judge: (d: FDeal) => RiskLevel; nameOf: (id: string) => string | null }) {
  const k = keyDeals(deals, categories, period);
  if (k.deals.length === 0) return null;
  const atRisk = k.deals.filter((x) => judge(x.deal) === "at_risk").length;
  return (
    <section aria-label="Key deals" className="space-y-1 rounded-lg border border-default bg-base/40 p-2 text-xs">
      <p className="font-semibold text-primary">
        Key deals for {period.replace("-", " ")}
        <span className="font-normal text-secondary">
          {" "}· the {k.deals.length === k.outOf ? k.deals.length : `${k.deals.length} largest of ${k.outOf}`} open deal{k.outOf === 1 ? "" : "s"} closing this quarter, {money(k.total)}
          {atRisk > 0 && <span className="text-amber-700 dark:text-amber-300"> · {atRisk} at risk</span>}
        </span>
      </p>
      <ol className="ml-4 list-decimal space-y-0.5 text-secondary">
        {k.deals.map(({ deal, amount, category }) => {
          const risk = RISK_WORD[judge(deal)];
          const overdue = !!deal.closeDate && String(deal.closeDate).slice(0, 10) < today;
          return (
            <li key={deal.id ?? `${deal.name}-${amount}`}>
              {deal.id ? (
                <Link href={`/dashboard/remote-sales/pipeline?p=${deal.id}`} className="text-brand hover:underline">{deal.name ?? "Unnamed deal"}</Link>
              ) : (
                <span>{deal.name ?? "Unnamed deal"}</span>
              )}{" "}
              <span className="tabular-nums text-primary">{money(amount)}</span>
              <span className="text-muted">
                {" "}· {nameOf(deal.repId) ?? "Unnamed teammate"} · {category ? shownCategory(categoryList, { category: category as DealCategory, label: deal.forecastLabel })?.name ?? category : "No category"} · closes {String(deal.closeDate).slice(0, 10)}
              </span>
              {overdue && <span className="text-amber-700 dark:text-amber-300"> · close date passed</span>}
              {risk && <span className={risk === "At risk" ? " text-amber-700 dark:text-amber-300" : " text-muted"}> · {risk}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
