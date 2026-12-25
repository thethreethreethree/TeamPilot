"use client";

import { useEffect, useState } from "react";
import { RISK_WORDS, type RiskReason } from "@/lib/coach/remote/dealRisk";
import { MIN_SAMPLE, type WarningOutcome } from "@/lib/coach/remote/revenue/warningOutcomes";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Beside the warning limits (gap C-DEAL-28): how each warning turned out on the deals that closed in the last year —
 * won with it against won without it. Read-only: the manager decides whether a limit should change (§3.3).
 */
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

export function WarningOutcomes() {
  const [res, setRes] = useState<{ deals: number; won: number; rows: WarningOutcome[] } | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/deal-warning-limits/outcomes", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { deals: number; won: number; rows: WarningOutcome[] };
        if (live) setRes(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-xs text-secondary">Couldn&apos;t load how the warnings turned out.</LoadFailedLine>;
  if (!res) return null;
  return (
    <section aria-label="How each warning turned out" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">How each warning turned out</p>
      {res.deals === 0 ? (
        <p className="text-secondary">No deal the nightly record watched has closed in the last year yet. Each warning&apos;s win rate shows here once deals close.</p>
      ) : (
        <>
          <p className="text-secondary">
            Of {res.deals} closed {res.deals === 1 ? "deal" : "deals"} the nightly record watched, {res.won} won. A warning whose deals win about as often as the rest isn&apos;t warning of much; one whose deals rarely win is worth acting on sooner.
          </p>
          <table className="w-full text-left">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1 font-medium">Warning</th>
                <th className="py-1 text-right font-medium">Deals with it</th>
                <th className="py-1 text-right font-medium">Won with it</th>
                <th className="py-1 text-right font-medium">Won without it</th>
              </tr>
            </thead>
            <tbody>
              {res.rows.map((r) => {
                const worse = r.carriedRate !== null && r.othersRate !== null && r.carriedRate < r.othersRate;
                return (
                  <tr key={r.reason} className="border-t border-default">
                    <td className="py-1 text-primary">{RISK_WORDS[r.reason as RiskReason]}</td>
                    <td className="py-1 text-right tabular-nums text-secondary">{r.carried}</td>
                    <td className={`py-1 text-right tabular-nums ${worse ? "font-semibold text-amber-700 dark:text-amber-300" : "text-primary"}`}>{pct(r.carriedRate)}</td>
                    <td className="py-1 text-right tabular-nums text-secondary">{pct(r.othersRate)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-[11px] text-muted">A rate needs at least {MIN_SAMPLE} closed deals on its side; below that it shows a dash.</p>
        </>
      )}
    </section>
  );
}
