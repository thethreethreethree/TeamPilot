"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { withTeam } from "@/lib/coach/remote/teamQuery";

/**
 * Calls that weren't processed, and why (RSS Phase 15a; Gong F5.9). For managers, on Coaching: a count per reason and
 * the calls themselves, over 7 / 30 / 90 days. Renders nothing for a rep (the route is manager-only) and says so plainly
 * when every call was processed. A failed load says it failed — never "none".
 */
type Call = { sessionId: string; repName: string; startedAt: string; label: string | null; reason: string; kind: "failed" | "not_scored" };
type Wire = { days: number; calls: Call[]; total: number; byReason: Array<{ reason: string; kind: "failed" | "not_scored"; count: number }> };
const PERIODS = [7, 30, 90] as const;
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function SkippedCalls({ team }: { team?: string }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [wire, setWire] = useState<Wire | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "failed" | "hidden">("loading");
  const [showAll, setShowAll] = useState(false);
  // Try again reads the same period once more. The line used to say to pick a period, and picking the one already
  // chosen did nothing (2026-12-24 sweep).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState("loading");
    fetch(withTeam(`/api/coach/remote/skipped-calls?days=${days}`, team), { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403) return setState("hidden");
        if (!r.ok) return setState("failed");
        setWire((await r.json()) as Wire);
        setState("ok");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [days, team, attempt]);

  if (state === "hidden") return null;
  const calls = wire?.calls ?? [];
  const shown = showAll ? calls : calls.slice(0, 10);
  return (
    <section aria-label="Calls not processed" className="rounded-2xl border border-default bg-base p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden /> Calls not processed
        </h2>
        <div className="flex gap-1" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={days === p} onClick={() => setDays(p)} className={`rounded px-1.5 py-0.5 text-[11px] ${days === p ? "bg-surface-raised font-semibold text-primary" : "text-muted hover:text-primary"}`}>
              {p} days
            </button>
          ))}
        </div>
      </div>
      {state === "loading" && <p className="mt-1 text-xs text-muted">Loading…</p>}
      {state === "failed" && <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="mt-1 text-xs text-secondary">Couldn&apos;t load the calls that weren&apos;t processed.</LoadFailedLine>}
      {state === "ok" && wire && (
        wire.total === 0 ? (
          <p className="mt-1 text-xs text-secondary">Every phone and video call in the last {wire.days} days was processed.</p>
        ) : (
          <>
            <ul className="mt-2 flex flex-wrap gap-2">
              {wire.byReason.map((r) => (
                <li key={r.reason} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary">
                  <span className="font-semibold text-primary tabular-nums">{r.count}</span> {r.reason}
                  {r.kind === "not_scored" && <span className="text-muted"> (skipped on purpose)</span>}
                </li>
              ))}
            </ul>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-xs">
                <thead className="text-[11px] text-muted">
                  <tr>
                    <th className="py-1 font-normal">Call</th>
                    <th className="py-1 font-normal">Rep</th>
                    <th className="py-1 font-normal">Why</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.sessionId} className="border-t border-default">
                      <td className="py-1.5">
                        <Link href={`/dashboard/remote-sales/calls/${c.sessionId}`} className="text-brand hover:underline">
                          {c.label || "Call"} · {when(c.startedAt)}
                        </Link>
                      </td>
                      <td className="py-1.5 text-secondary">{c.repName}</td>
                      <td className="py-1.5 text-primary">{c.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {calls.length > 10 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-[11px] text-brand hover:underline">
                {showAll ? "Show fewer" : `Show all ${calls.length}`}
              </button>
            )}
            {wire.total > calls.length && <p className="mt-1 text-[11px] text-muted">Showing the latest {calls.length} of {wire.total}.</p>}
          </>
        )
      )}
    </section>
  );
}
