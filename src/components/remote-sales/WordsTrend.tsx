"use client";

import { useState } from "react";
import { errorText } from "@/lib/http/errorText";

/**
 * Words trend on Search (Gong "Trends: explore calls by words said, speaker and time"; gap C-CI-90): for the words in the
 * search box, the share of each week's phone and video calls they were said on — by anyone, the rep or the customer, as
 * "Said by" is set. Asked for on a click (it reads every call in the window), from /api/coach/remote/search/trend. Each
 * bar says its numbers; a week with no calls is a dash, not a zero.
 */
type Week = { week: string; calls: number; matched: number; share: number | null };
const WEEKS = [8, 12, 26] as const;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const label = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function WordsTrend({ q, saidBy }: { q: string; saidBy: "all" | "rep" | "customer" }) {
  const [weeks, setWeeks] = useState<(typeof WEEKS)[number]>(12);
  const [data, setData] = useState<Week[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (n: number) => {
    setBusy(true);
    setError(null);
    try {
      const p = new URLSearchParams({ q, weeks: String(n), ...(saidBy !== "all" ? { saidBy } : {}) });
      const r = await fetch(`/api/coach/remote/search/trend?${p}`);
      const j = (await r.json().catch(() => ({}))) as { weeks?: unknown; error?: string };
      if (!r.ok || !Array.isArray(j.weeks)) throw new Error(j.error ?? "Couldn't build the trend.");
      setData(j.weeks as Week[]);
    } catch (e) {
      setData(null);
      setError(errorText(e, "Couldn't build the trend."));
    } finally {
      setBusy(false);
    }
  };

  const who = saidBy === "rep" ? " by the rep" : saidBy === "customer" ? " by the customer" : "";
  const top = data ? Math.max(0.0001, ...data.map((w) => w.share ?? 0)) : 1;
  const total = data ? data.reduce((a, w) => ({ calls: a.calls + w.calls, matched: a.matched + w.matched }), { calls: 0, matched: 0 }) : null;

  return (
    <section aria-label="Words trend" className="space-y-2 rounded-xl border border-default bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-primary">Trend: “{q}”{who}</span>
        <div role="group" aria-label="Weeks" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-[11px]">
          {WEEKS.map((n) => (
            <button key={n} type="button" aria-pressed={weeks === n} onClick={() => { setWeeks(n); if (data) void load(n); }} className={`px-2 py-0.5 ${weeks === n ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
              {n} weeks
            </button>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void load(weeks)} className="rounded-lg bg-brand px-2 py-0.5 font-semibold text-black disabled:opacity-50">
          {busy ? "Counting…" : data ? "Refresh" : "Show trend"}
        </button>
      </div>
      {error && <p role="alert" className="text-amber-700 dark:text-amber-400">{error}</p>}
      {data && total && (
        <>
          <p className="text-secondary">
            Said on {total.matched} of {total.calls} call{total.calls === 1 ? "" : "s"}
            {total.calls > 0 ? ` (${pct(total.matched / total.calls)})` : ""} over {data.length} weeks.
          </p>
          <ol className="space-y-0.5" aria-label="Share of calls by week">
            {data.map((w) => (
              <li key={w.week} className="flex items-center gap-2">
                <span className="w-14 shrink-0 tabular-nums text-muted">{label(w.week)}</span>
                <span className="relative h-3 flex-1 rounded bg-surface-raised">
                  {w.share !== null && w.share > 0 && <span className="absolute inset-y-0 left-0 rounded bg-brand" style={{ width: `${(w.share / top) * 100}%` }} />}
                </span>
                <span className="w-28 shrink-0 text-right tabular-nums text-secondary">{w.share === null ? "— no calls" : `${pct(w.share)} · ${w.matched}/${w.calls}`}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
