"use client";

import { useEffect, useState } from "react";
import { coverage, dealCategories, metrics, periodOf, scopeTarget, type FDeal, type TargetRow } from "@/lib/coach/remote/revenue/forecast";
import { wholeDollars } from "@/lib/format/wholeDollars";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The quarter at a glance on the deal board (Gong deal-board tiles; gap C-DEAL-75): closed won against the target, the
 * share reached, and pipeline coverage — the same numbers as the Forecast view (metrics, coverage, scopeTarget), for the
 * pipeline on screen: yours, your team's, or one rep's. Read only; the target is set on the Forecast view.
 */
const money = wholeDollars;

type Forecast = { viewerId: string; targets: TargetRow[] };

export function QuarterTarget({ deals, whose, today, onOpenForecast, people }: { deals: FDeal[]; whose: string; today: string; onOpenForecast: () => void; /** The team view's rows (teamRows); the reps behind the deals when not given. */ people?: string[] }) {
  const period = periodOf(today);
  const [data, setData] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/forecast?period=${period}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Partial<Forecast>) => {
        if (!Array.isArray(j.targets) || typeof j.viewerId !== "string") throw new Error("shape");
        if (live) setData(j as Forecast);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [period, attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read this quarter&apos;s target.</LoadFailedLine>;
  if (!data) return null;
  // Whose numbers: yours (your share of each deal), the team's (every deal shown), or the one rep picked.
  const team = whose === "team";
  const person = whose === "mine" ? data.viewerId : team ? undefined : whose;
  // The team's people as the Forecast board counts them: everyone with a deal shown, and the viewer (review 2026-12-13:
  // leaving the viewer out made the two boards disagree when no team target is set).
  const target = person ? scopeTarget(data.targets, data.viewerId, period, [person], false) : scopeTarget(data.targets, data.viewerId, period, [...new Set([...(people ?? deals.map((d) => d.repId)), data.viewerId])], true);
  const won = metrics(deals, period, person).closedWon;
  const cover = coverage(deals, dealCategories(deals), period, target, today, person);
  const quarter = period.replace("-", " ");
  return (
    <section aria-label="This quarter" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-default bg-surface px-3 py-2 text-xs">
      <span className="text-[11px] uppercase tracking-wider text-muted">{quarter}</span>
      {target ? (
        <>
          <span className="text-secondary">
            <span className="font-semibold tabular-nums text-primary">{money(won)}</span> won of {money(target)} target
            <span className="ml-1 tabular-nums text-primary">({Math.round((won / target) * 100)}%)</span>
          </span>
          {cover && (
            <span className="text-secondary" title={cover.reached ? "Closed won already meets the target" : `${money(cover.open)} open closing this quarter ÷ ${money(cover.remaining)} still needed`}>
              {cover.reached ? "Target reached" : <><span className="font-semibold tabular-nums text-primary">{(Math.floor(cover.ratio! * 10) / 10).toFixed(1)}×</span> pipeline coverage</>}
            </span>
          )}
        </>
      ) : (
        <span className="text-secondary"><span className="font-semibold tabular-nums text-primary">{money(won)}</span> won · no target set for this quarter</span>
      )}
      <button type="button" onClick={onOpenForecast} className="ml-auto text-brand hover:underline">Open forecast</button>
    </section>
  );
}
