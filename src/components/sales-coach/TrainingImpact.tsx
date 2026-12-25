"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Loader2, TrendingUp } from "lucide-react";
import { MIN_CLOSED } from "@/lib/coach/remote/winLoss";
import type { Side } from "@/lib/coach/remote/coachingImpact";
import { sideText } from "@/components/remote-sales/CoachingImpact";

/**
 * Training → Practice and win rate (gap C-ENAB-38). For managers: per practice scenario, how many reps completed it and
 * the win rate on THEIR deals closed before they did against after — each rep against their own earlier deals. A rate
 * from MIN_CLOSED closed deals a side; the card says it is not proof of cause (§3.5).
 */
type Program = { scenarioId: string; title: string | null; reps: number; before: Side; after: Side };

export function TrainingImpact() {
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/training-impact", { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403) return setState("hidden");
        if (!r.ok) return setState("failed");
        setPrograms(((await r.json()) as { programs: Program[] }).programs ?? []);
        setState("ok");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [attempt]);

  if (state === "hidden") return null;
  return (
    <section aria-label="Practice and win rate" className="rounded-2xl border border-default bg-surface p-4 space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><TrendingUp className="h-4 w-4 text-brand" aria-hidden /> Practice and win rate</h2>
      {state === "loading" ? (
        <p className="flex items-center gap-1 text-xs text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Loading…</p>
      ) : state === "failed" || !programs ? (
        <LoadFailedLine
          onRetry={() => {
            setState("loading");
            setAttempt((n) => n + 1);
          }}
          className="text-xs text-amber-700 dark:text-amber-300"
        >
          Couldn&apos;t read the practice and deals behind this.
        </LoadFailedLine>
      ) : programs.length === 0 ? (
        <p className="text-xs text-muted">No rep has completed an assigned scenario yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr><th className="py-1 pr-3 font-medium">Scenario</th><th className="py-1 pr-3 font-medium">Reps who completed it</th><th className="py-1 pr-3 font-medium">Their deals before</th><th className="py-1 font-medium">Their deals after</th></tr>
            </thead>
            <tbody>
              {programs.map((p) => (
                <tr key={p.scenarioId} className="border-t border-default">
                  <td className="py-1.5 pr-3 text-primary">{p.title ?? "A scenario"}</td>
                  <td className="py-1.5 pr-3 text-secondary">{p.reps}</td>
                  <td className="py-1.5 pr-3 text-secondary">{sideText(p.before)}</td>
                  <td className="py-1.5 text-secondary">{sideText(p.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-muted">
        Completed = the first passing attempt, or the first attempt when a scenario has no pass mark. Each rep&apos;s deals closed in the last year are split at the day they completed it. A rate shows from {MIN_CLOSED} closed deals. This sets the outcome beside the practice; it does not prove the practice caused it.
      </p>
    </section>
  );
}
