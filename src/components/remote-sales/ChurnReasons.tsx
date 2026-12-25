"use client";

import { useEffect, useState } from "react";
import type { ChurnReasons as Data } from "@/lib/coach/remote/revenue/churnReasons";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Why customers churned (Gong gap C-CS-11): the risks the last account brief before each churn cited, counted per
 * customer. Shown only once a customer has churned (a lost renewal). Shares only from enough customers with a brief.
 */
const WORD: Record<string, string> = { sentiment: "Sentiment", competitor: "Competitor", budget: "Budget", timing: "Timing", champion: "Champion", engagement: "Engagement" };

export function ChurnReasons() {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again: the read runs again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/accounts/churn-reasons", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Data;
        if (typeof j?.churned !== "number" || !Array.isArray(j.kinds)) throw new Error("shape");
        if (live) setD(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read why customers churned.</LoadFailedLine>;
  if (!d || d.churned === 0) return null;
  return (
    <section aria-label="Why customers churned" className="rounded-xl border border-default bg-surface p-3 text-xs">
      <p className="font-semibold text-primary">Why customers churned</p>
      <p className="text-[11px] text-secondary">
        {d.churned} customer{d.churned === 1 ? "" : "s"} churned (a lost renewal). The risks below are the ones each one&apos;s last account brief before it churned cited from calls.
      </p>
      {d.withBrief === 0 ? (
        <p className="mt-1 text-secondary">None of them had an account brief before churning that you can read, so there&apos;s nothing to count yet.</p>
      ) : d.kinds.length === 0 ? (
        <p className="mt-1 text-secondary">Their last briefs cited no risks.</p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {d.kinds.map((k) => (
            <li key={k.kind} className="flex items-center gap-2">
              <span className="w-24 text-primary">{WORD[k.kind] ?? k.kind}</span>
              {d.showShares && <span className="h-1.5 rounded-full bg-amber-500/70" style={{ width: `${Math.round((k.accounts / d.withBrief) * 120)}px` }} aria-hidden />}
              <span className="tabular-nums text-secondary">
                {k.accounts} of {d.withBrief}
                {d.showShares ? ` (${Math.round((k.accounts / d.withBrief) * 100)}%)` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {d.noBrief > 0 && d.withBrief > 0 && <p className="mt-1 text-[11px] text-muted">{d.noBrief} had no brief before churning that you can read, so {d.noBrief === 1 ? "it isn't" : "they aren't"} counted.</p>}
      {!d.showShares && d.withBrief > 0 && <p className="mt-1 text-[11px] text-muted">Shares show from 5 churned customers with a brief.</p>}
    </section>
  );
}
