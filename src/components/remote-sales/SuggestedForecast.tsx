"use client";

import { useEffect, useState } from "react";
import type { RiskLevel } from "@/lib/coach/remote/dealRisk";
import type { OddsTable } from "@/lib/coach/remote/revenue/dealOdds";
import { LEVEL_WORD } from "@/lib/coach/remote/revenue/dealOdds";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";
import { suggestedForecast } from "@/lib/coach/remote/revenue/suggestedForecast";
import { loadTable } from "./DealOdds";
import { wholeDollars } from "@/lib/format/wholeDollars";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Suggested forecast (Gong gap C-FCST-21), under the forecast board: closed won plus each open deal closing this quarter
 * at how often this team's closed deals at its warning level were won. A reference beside the person's own Commit —
 * never filled in for them (§3.3). With too little history for any deal's level, it says so instead of a number.
 */
const money = wholeDollars;

export function SuggestedForecast({ deals, categories, period, judge, who }: { deals: FDeal[]; categories: Record<string, string>; period: string; judge: (d: FDeal) => RiskLevel; who: Array<{ label: string; userId?: string }> }) {
  const [table, setTable] = useState<OddsTable | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadTable().then((t) => live && setTable(t), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read how your closed deals ended, so there&apos;s no suggested forecast.</LoadFailedLine>;
  if (!table || !who.length) return null;
  return (
    <section aria-label="Suggested forecast" className="space-y-1 rounded-lg border border-default bg-base/40 p-2 text-xs">
      <p className="font-semibold text-primary">Suggested forecast for {period.replace("-", " ")}</p>
      <ul className="space-y-0.5">
        {who.map((w) => {
          const s = suggestedForecast(deals, categories, period, judge, table, w.userId);
          return (
            <li key={w.label} className="text-secondary">
              <span className="text-primary">{w.label}:</span>{" "}
              {s.ready ? (
                <>
                  <span className="font-semibold tabular-nums text-primary">{money(s.amount)}</span> — {money(s.won)} closed won plus {money(s.fromOpen)} expected from {s.open} open deal{s.open === 1 ? "" : "s"} closing this quarter
                  {s.unpriced ? ` (${s.unpriced} with no amount add nothing)` : ""}.
                </>
              ) : s.open === 0 ? (
                <>{money(s.won)} closed won; no open deals close this quarter.</>
              ) : (
                <>not enough closed deals yet that last read {s.short.map((l) => LEVEL_WORD[l]).join(" or ")} to weigh {s.open === 1 ? "the open deal" : "every open deal"}, so no suggestion.</>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-muted">
        Each open deal counts at the share of your team&apos;s closed deals at its warning level that were won, assuming a deal won is won this quarter. Deals marked Omitted are left out. It&apos;s a reference for your own Commit, not a number filled in for you.
      </p>
    </section>
  );
}
