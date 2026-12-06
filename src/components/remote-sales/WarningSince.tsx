"use client";

import { useEffect, useState } from "react";
import { warningSince, type Since, type Snapshot } from "@/lib/coach/remote/revenue/warningSince";

/**
 * Revenue R17a (Gong F20.5): under each warning on the deal's Warnings tab, how long it has been on the nightly record —
 * "On every nightly check since 3 Dec", or "Not on the last nightly check" for one that appeared since. Read from
 * /api/coach/remote/prospects/:pid/warning-history and judged by warningSince (only what the snapshots show; a missed
 * night ends a run; a stale record claims nothing). A failed read is said once, above the list — never shown as "new".
 */
export type SinceState = Record<string, Since> | "failed" | null;

export function useWarningSince(dealId: string | null, reasons: string[]): SinceState {
  const [hist, setHist] = useState<{ today: string; days: Snapshot[] } | "failed" | null>(null);
  useEffect(() => {
    if (!dealId) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch(`/api/coach/remote/prospects/${encodeURIComponent(dealId)}/warning-history`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as { today: string; days: Snapshot[] };
        if (live) setHist({ today: j.today, days: j.days ?? [] });
      } catch {
        if (live) setHist("failed");
      }
    })();
    return () => {
      live = false;
    };
  }, [dealId]);
  if (hist === null || hist === "failed") return hist;
  return warningSince(reasons, hist.days, hist.today);
}

const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

export function SinceLine({ since }: { since: Since | undefined }) {
  if (!since) return null;
  return (
    <p className="mt-0.5 text-[11px] text-muted">
      {since.kind === "since" ? `On every nightly check since ${dayWords(since.day)}` : "Not on the last nightly check"}
    </p>
  );
}
