"use client";

import { useEffect, useState } from "react";
import type { RiskLevel } from "@/lib/coach/remote/dealRisk";
import { oddsFor, oddsSentence, type OddsTable } from "@/lib/coach/remote/revenue/dealOdds";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * How deals like this one end (0480; Gong gap C-ENG-28): this team's closed deals at the deal's warning level, and how
 * many were won. Said as "not enough history yet" until there is enough — never a made-up score.
 */
let cached: Promise<OddsTable> | null = null;
/** The team's odds table, read once per page and shared (the forecast's suggestion reads the same one, C-FCST-21). */
export const loadTable = () =>
  (cached ??= fetch("/api/coach/remote/deal-odds", { cache: "no-store" }).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    return ((await r.json()) as { table: OddsTable }).table;
  }).catch((e) => {
    cached = null; // a failed read is tried again next time, never kept
    throw e;
  }));

/** Tests only: forget the shared read. */
export const resetDealOddsCache = () => {
  cached = null;
};

export function DealOdds({ level }: { level: RiskLevel }) {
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
  if (failed) return <LoadFailedLine onRetry={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-[11px] text-muted">Couldn&apos;t read how your closed deals ended.</LoadFailedLine>;
  if (!table) return null;
  const o = oddsFor(table, level);
  return (
    <div className="rounded-lg border border-default bg-base/40 p-2" aria-label="How deals like this end">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">How deals like this end</p>
      <p className={`text-xs ${o.pct === null ? "text-secondary" : "font-medium text-primary"}`}>{oddsSentence(o, level)}</p>
      <p className="text-[10px] text-muted">From the closed deals you can see and the last warning each read on the nightly record before it closed.</p>
    </div>
  );
}
