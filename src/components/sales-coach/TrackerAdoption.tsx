"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { Loader2 } from "lucide-react";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

// No answer, or a gateway page with no sentence: the goal may have been saved. A goal is a new row and the newest wins
// (adoption/route.ts PUT insert; GET reads order id desc, limit 1), so saving again is safe (sweep 2026-12-26).
const GOAL_NO_ANSWER = "The server did not answer, so the goal may or may not have been saved. Saving it again is safe.";

/**
 * How often the team says a tracked message (2026-11-23, adoption.ts). Overall share of calls, week by week, and per
 * rep — alphabetical, never ranked. Counts only calls since the tracker started listening; calls not analyzed yet are
 * named, not counted as misses.
 */
type Res = {
  calls: number;
  said: number;
  rate: number | null;
  since: string;
  days: number;
  awaitingAnalysis: number;
  reps: Array<{ repId: string; name: string; calls: number; said: number; rate: number | null }>;
  weeks: Array<{ weekStart: string; calls: number; said: number; rate: number | null }>;
  goal: { direction: "at_least" | "at_most"; targetPct: number } | null;
  goalStatus: "met" | "not_met" | null;
  canSetGoal: boolean;
};
const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
// A week's first day is a calendar day ("2026-12-07"), not an instant: read as midnight UTC it showed the day before
// west of UTC (audit 2026-12-15), so it is formatted in UTC, as the team call stats weeks already are.
const weekDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

export function TrackerAdoption({ trackerId }: { trackerId: string }) {
  const [days, setDays] = useState<30 | 90>(90);
  const [res, setRes] = useState<Res | null>(null);
  const [failed, setFailed] = useState(false);
  const [editGoal, setEditGoal] = useState(false);
  const [dir, setDir] = useState<"at_least" | "at_most">("at_least");
  const [target, setTarget] = useState("60");
  const [goalErr, setGoalErr] = useState<string | null>(null);
  const saveGoal = async (clear: boolean) => {
    setGoalErr(null);
    const r = await fetch(`/api/coach/remote/trackers/${trackerId}/adoption`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clear ? { clear: true } : { direction: dir, targetPct: Number(target) }),
    }).catch(() => null);
    if (!r) return setGoalErr(GOAL_NO_ANSWER);
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) return setGoalErr(answerMayHaveLanded(r.status, j) ? GOAL_NO_ANSWER : j.error ?? "Couldn't save the goal.");
    setEditGoal(false);
    await load();
  };

  // The 30/90 toggle stays clickable mid-read; only the newest read may land, or 90 days' rate shows under "30 days".
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setFailed(false);
    setRes(null);
    try {
      const r = await fetch(`/api/coach/remote/trackers/${trackerId}/adoption?days=${days}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const body = (await r.json()) as Res;
      if (seq !== loadSeq.current) return;
      setRes(body);
    } catch {
      if (seq === loadSeq.current) setFailed(true);
    }
  }, [trackerId, days]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mt-1 w-full rounded-lg border border-default bg-base p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-primary">How often it&apos;s said</p>
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {([30, 90] as const).map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2 py-0.5 ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {failed ? (
        <p role="alert" className="mt-2 text-muted">
          Couldn&apos;t work out adoption.{" "}
          <button type="button" onClick={() => void load()} className="underline">Try again</button>
        </p>
      ) : !res ? (
        <p className="mt-2 flex items-center gap-1.5 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Counting…</p>
      ) : res.calls === 0 ? (
        <p className="mt-2 text-secondary">No analyzed phone or video calls since {day(res.since)} yet.</p>
      ) : (
        <>
          <p className="mt-2 text-secondary">
            <span className="text-base font-semibold text-primary">{pct(res.rate)}</span> of calls since {day(res.since)} said it ({res.said} of {res.calls}).
            {res.awaitingAnalysis > 0 ? ` ${res.awaitingAnalysis} more ${res.awaitingAnalysis === 1 ? "call isn't" : "calls aren't"} analyzed yet and aren't counted.` : ""}
          </p>
          {res.goal ? (
            <p className={`mt-1 ${res.goalStatus === "met" ? "text-emerald-700 dark:text-emerald-300" : res.goalStatus === "not_met" ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
              Goal: {res.goal.direction === "at_least" ? "at least" : "at most"} {res.goal.targetPct}% of calls
              {res.goalStatus === "met" ? " — on target" : res.goalStatus === "not_met" ? " — not there yet" : ""}
            </p>
          ) : res.canSetGoal ? (
            <p className="mt-1 text-muted">No goal set for this message.</p>
          ) : null}
          {res.canSetGoal && (
            <div className="mt-1">
              {!editGoal ? (
                <button type="button" onClick={() => setEditGoal(true)} className="text-[11px] text-brand hover:underline">
                  {res.goal ? "Change goal" : "Set a goal"}
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <select value={dir} onChange={(e) => setDir(e.currentTarget.value as "at_least" | "at_most")} aria-label="Goal direction" className="rounded border border-default bg-surface px-1 py-0.5 text-xs text-primary">
                    <option value="at_least">Said in at least</option>
                    <option value="at_most">Said in at most</option>
                  </select>
                  <input value={target} onChange={(e) => setTarget(e.currentTarget.value.replace(/[^0-9]/g, "").slice(0, 3))} inputMode="numeric" aria-label="Goal percentage" className="w-12 rounded border border-default bg-surface px-1 py-0.5 text-xs text-primary" />
                  <span className="text-secondary">% of calls</span>
                  <button type="button" onClick={() => void saveGoal(false)} disabled={!target || Number(target) > 100} className="rounded bg-ember-400 px-2 py-0.5 text-[11px] font-semibold text-ink-950 disabled:opacity-50">Save</button>
                  {res.goal && <button type="button" onClick={() => void saveGoal(true)} className="text-[11px] text-muted hover:text-primary">Clear goal</button>}
                  <button type="button" onClick={() => setEditGoal(false)} className="text-[11px] text-muted hover:text-primary">Cancel</button>
                </div>
              )}
              {goalErr && <p role="alert" className="text-amber-700 dark:text-amber-300">{goalErr}</p>}
            </div>
          )}
          {res.weeks.length > 1 && (
            <div className="mt-2 flex items-end gap-1" aria-label="Share of calls by week">
              {res.weeks.map((w) => (
                <div key={w.weekStart} className="flex w-8 flex-col items-center" title={`Week of ${weekDay(w.weekStart)}: ${w.said} of ${w.calls}`}>
                  <div className="flex h-12 w-4 items-end rounded bg-surface">
                    <div className="w-4 rounded bg-brand" style={{ height: `${Math.round((w.rate ?? 0) * 100)}%` }} />
                  </div>
                  <span className="mt-0.5 text-[10px] text-muted">{weekDay(w.weekStart)}</span>
                </div>
              ))}
            </div>
          )}
          <table className="mt-2 w-full text-left">
            <thead className="text-[10px] uppercase tracking-wide text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Rep</th>
                <th className="py-1 pr-2 text-right font-medium">Calls</th>
                <th className="py-1 pr-2 text-right font-medium">Said it</th>
                <th className="py-1 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {res.reps.map((r) => (
                <tr key={r.repId} className="border-t border-default">
                  <td className="py-1 pr-2 text-primary">{r.name}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-secondary">{r.calls}</td>
                  <td className="py-1 pr-2 text-right tabular-nums text-secondary">{r.said}</td>
                  <td className="py-1 text-right tabular-nums text-primary">{pct(r.rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-muted">Counts calls since the tracker started listening, using each call&apos;s current transcript. Listed alphabetically.</p>
        </>
      )}
    </div>
  );
}
