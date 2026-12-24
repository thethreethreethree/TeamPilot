"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Loader2, TrendingUp } from "lucide-react";
import { withTeam } from "@/lib/coach/remote/teamQuery";
import { MIN_CLOSED } from "@/lib/coach/remote/winLoss";
import type { Side } from "@/lib/coach/remote/coachingImpact";

/**
 * Remote Sales → Coaching → Coaching and win rate (gap C-ENAB-47; Gong "higher attainment in months when they were
 * coached"). For managers: over the last year, the win rate on deals each rep closed in months they were coached (an
 * open coaching plan, or a pattern marked coached) against months they weren't — team first, then each rep. A rate shows
 * from MIN_CLOSED closed deals on a side; below that, the counts. The screen says it is not proof of cause (§3.5).
 */
type Row = { repId: string; repName: string | null; coached: Side; notCoached: Side; coachedMonths: number };
type Resp = { windowDays: number; team: { coached: Side; notCoached: Side }; reps: Row[] };

export function sideText(s: Side): string {
  const n = s.won + s.lost;
  if (n === 0) return "no closed deals";
  if (s.rate === null) return `won ${s.won} of ${n} (too few for a rate)`;
  return `${Math.round(s.rate * 100)}% (won ${s.won} of ${n})`;
}

export function CoachingImpact({ team }: { team?: string } = {}) {
  const [data, setData] = useState<Resp | null>(null);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  // Try again runs the read once more; it says Loading while it reads (2026-12-24 sweep: the line said to reload).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState("loading");
    fetch(withTeam("/api/coach/remote/coaching-impact", team), { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403) return setState("hidden");
        if (!r.ok) return setState("failed");
        setData((await r.json()) as Resp);
        setState("ok");
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [team, attempt]);

  if (state === "hidden") return null;
  return (
    <section aria-label="Coaching and win rate" className="rounded-xl border border-default bg-surface p-4 space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary"><TrendingUp className="h-4 w-4 text-brand" aria-hidden /> Coaching and win rate</h2>
      {state === "loading" ? (
        <p className="flex items-center gap-1 text-xs text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Loading…</p>
      ) : state === "failed" || !data ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t read the deals and coaching behind this.</LoadFailedLine>
      ) : data.reps.length === 0 ? (
        <p className="text-xs text-muted">No deals closed on your team in the last year yet.</p>
      ) : (
        <>
          <p className="text-xs text-primary">
            Team: <span className="font-semibold">{sideText(data.team.coached)}</span> in months a rep was coached, against{" "}
            <span className="font-semibold">{sideText(data.team.notCoached)}</span> in months they weren&apos;t.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr><th className="py-1 pr-3 font-medium">Rep</th><th className="py-1 pr-3 font-medium">Months coached</th><th className="py-1 pr-3 font-medium">Coached months</th><th className="py-1 font-medium">Other months</th></tr>
              </thead>
              <tbody>
                {data.reps.map((r) => (
                  <tr key={r.repId} className="border-t border-default">
                    <td className="py-1.5 pr-3 text-primary">{r.repName ?? "A rep"}</td>
                    <td className="py-1.5 pr-3 text-secondary">{r.coachedMonths}</td>
                    <td className="py-1.5 pr-3 text-secondary">{sideText(r.coached)}</td>
                    <td className="py-1.5 text-secondary">{sideText(r.notCoached)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="text-[11px] text-muted">
        Deals closed in the last {data?.windowDays ?? 365} days, by the month they closed. A month counts as coached when the rep had a coaching plan open in it or a manager marked one of their patterns coached in it. A rate shows from {MIN_CLOSED} closed deals. This sets the outcome beside the coaching; it does not prove the coaching caused it — deal mix, season and workload change month to month.
      </p>
    </section>
  );
}
