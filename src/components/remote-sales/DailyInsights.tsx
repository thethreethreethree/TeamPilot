"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { ALERT_WORDS, type AlertKind } from "@/lib/coach/remote/interactionAlerts";
import type { Behavior, TrackerTrend } from "@/lib/coach/remote/dailyInsights";
import type { StatKey } from "@/lib/coach/remote/teamStats";

/**
 * Today's insights (Gong gap C-CI-91), for managers at the top of Remote Sales → Market: the trackers whose mention rate
 * moved most, the unusual calls, and where the top performers' talk stats differ from the rest — each a counted fact
 * with its numbers, period and sample size, and nothing shown below its minimum sample. Not an AI verdict. A rep sees
 * nothing here (the route answers managers only).
 */
type Resp = {
  days: number; baseDays: number; calls: number; trackersCapped: boolean;
  trackers: { trends: TrackerTrend[]; unchanged: number; withheld: number; considered: number };
  unusual: { baselineCalls: number; needed: number; calls: Array<{ sessionId: string; repName: string; startedAt: string; kinds: AlertKind[] }>; more: number };
  top: { topReps: number; restReps: number; behaviors: Behavior[]; reason: "not_enough_scored" | "not_enough_rest" | null };
  rules: { minRecentCalls: number; minBaseCalls: number; minGroupCalls: number; minRestReps: number; minBaseline: number; topRule: string };
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const mmss = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const STAT: Record<StatKey, { label: string; fmt: (v: number) => string }> = {
  talkRatioTime: { label: "Talk ratio", fmt: pct },
  longestRepMonologueMs: { label: "Longest monologue", fmt: mmss },
  longestCustomerStoryMs: { label: "Longest customer story", fmt: mmss },
  patienceMs: { label: "Patience (pause before answering)", fmt: (v) => `${(v / 1000).toFixed(1)} s` },
  repQuestionsPerHour: { label: "Questions per hour", fmt: (v) => String(Math.round(v * 10) / 10) },
  interactivity: { label: "Interactivity /10", fmt: (v) => String(Math.round(v * 10) / 10) },
  repWpm: { label: "Talking speed", fmt: (v) => `${Math.round(v)} wpm` },
};
const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString()} ${x === 1 ? one : many}`;

export function DailyInsights() {
  const [days, setDays] = useState<1 | 7>(7);
  const [data, setData] = useState<Resp | null>(null);
  const [failed, setFailed] = useState(false);
  const [managersOnly, setManagersOnly] = useState(false);
  // Only the newest read may land: switching the period while a read is out must not show the older period's numbers.
  const seq = useRef(0);
  const load = useCallback(async (d: 1 | 7) => {
    const mine = ++seq.current;
    try {
      const r = await fetch(`/api/coach/remote/daily-insights?days=${d}`, { cache: "no-store" });
      if (mine !== seq.current) return SUPERSEDED;
      if (r.status === 403) return setManagersOnly(true);
      if (!r.ok) throw new Error(String(r.status));
      const body = (await r.json()) as Resp;
      if (mine !== seq.current) return SUPERSEDED;
      setData(body);
      setFailed(false);
    } catch (e) {
      if (mine !== seq.current) return SUPERSEDED;
      setFailed(true);
      throw e;
    }
  }, []);
  useEffect(() => {
    load(days).catch(() => undefined);
  }, [load, days]);

  if (managersOnly) return null;
  // The words follow the numbers on screen (data.days), not the select, so an older load is never described as the new period.
  const when = (data?.days ?? days) === 1 ? "the last day" : "the last 7 days";
  return (
    <section className="rounded-xl border border-default bg-surface p-4 text-xs" aria-labelledby="daily-insights-title">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="daily-insights-title" className="text-sm font-semibold text-primary">Today&apos;s insights</h2>
        <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value) as 1 | 7)} aria-label="Compare which days" className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
          <option value={1}>The last day against the 28 before</option>
          <option value={7}>The last 7 days against the 28 before</option>
        </select>
      </div>
      {failed && <LoadFailedLine onRetry={() => load(days)} className="mb-2 text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t build today&apos;s insights.{data ? " What is shown is from the last load." : ""}</LoadFailedLine>}
      {!data && !failed && <p className="flex items-center gap-2 text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Counting your calls…</p>}
      {data && (
        <div className="space-y-3">
          <div>
            <h3 className="mb-1 font-semibold text-primary">Tracker trends</h3>
            {data.trackers.trends.length === 0 ? (
              <p className="text-secondary">
                {data.trackers.considered === 0
                  ? "No live trackers yet."
                  : data.trackers.unchanged > 0
                    ? `${n(data.trackers.unchanged, "tracker")} with enough calls on both sides kept the same rate.`
                    : `No tracker's mention rate moved with enough calls on both sides (it needs ${data.rules.minRecentCalls} calls in ${when} and ${data.rules.minBaseCalls} in the ${data.baseDays} days before).`}
              </p>
            ) : (
              <ul className="space-y-1 text-secondary">
                {data.trackers.trends.map((t) => (
                  <li key={t.trackerId}>
                    <span className="font-semibold text-primary">{t.name}</span>: on {t.recent.said} of {n(t.recent.calls, "call")} ({pct(t.recent.rate)}) in {when}, against {t.base.said} of {t.base.calls} ({pct(t.base.rate)}) in the {data.baseDays} days before — {t.changePts > 0 ? "up" : "down"} {Math.abs(t.changePts)} points.
                  </li>
                ))}
              </ul>
            )}
            {data.trackers.withheld > 0 && (data.trackers.trends.length > 0 || data.trackers.unchanged > 0) && <p className="mt-0.5 text-[11px] text-muted">{n(data.trackers.withheld, "tracker")} had too few calls to compare and {data.trackers.withheld === 1 ? "is" : "are"} left out.</p>}
            {data.trackersCapped && <p className="mt-0.5 text-[11px] text-muted">Only the first 200 live trackers by name were compared.</p>}
          </div>
          <div>
            <h3 className="mb-1 font-semibold text-primary">Unusual calls</h3>
            {data.unusual.needed > 0 ? (
              <p className="text-secondary">Nothing is called unusual until there are {data.rules.minBaseline} analyzed calls to compare with; {n(data.unusual.needed, "more call")} needed.</p>
            ) : data.unusual.calls.length === 0 ? (
              <p className="text-secondary">No call in {when} was further out than 9 in 10 of the team&apos;s {data.unusual.baselineCalls} analyzed calls.</p>
            ) : (
              <ul className="space-y-1 text-secondary">
                {data.unusual.calls.map((c) => (
                  <li key={c.sessionId}>
                    <Link href={`/dashboard/remote-sales/calls/${c.sessionId}`} className="font-semibold text-primary underline-offset-2 hover:underline">{c.repName}, {new Date(c.startedAt).toLocaleString()}</Link>: {c.kinds.map((k) => ALERT_WORDS[k]).join("; ")}.
                  </li>
                ))}
                {data.unusual.more > 0 && <li className="text-muted">And {n(data.unusual.more, "more call")} not listed here.</li>}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-1 font-semibold text-primary">Top performers against the rest</h3>
            {data.top.reason === "not_enough_scored" ? (
              <p className="text-secondary">Not enough scored calls to name top performers yet.</p>
            ) : data.top.reason === "not_enough_rest" ? (
              <p className="text-secondary">Fewer than {data.rules.minRestReps} other people had calls, so the rest can&apos;t be shown without showing one person&apos;s numbers.</p>
            ) : data.top.behaviors.length === 0 ? (
              <p className="text-secondary">No talk stat had {data.rules.minGroupCalls} measured calls on each side yet.</p>
            ) : (
              <table className="w-full text-left">
                <thead className="text-muted">
                  <tr><th className="py-1 pr-2 font-normal">Last 30 days</th><th className="py-1 pr-2 font-normal">Top performers ({data.top.topReps})</th><th className="py-1 font-normal">Everyone else ({data.top.restReps})</th></tr>
                </thead>
                <tbody>
                  {data.top.behaviors.map((b) => (
                    <tr key={b.key} className="border-t border-default">
                      <td className="py-1 pr-2 text-primary">{STAT[b.key].label}</td>
                      <td className="py-1 pr-2 text-secondary">{STAT[b.key].fmt(b.top)} <span className="text-muted">over {n(b.topCalls, "call")}</span></td>
                      <td className="py-1 text-secondary">{STAT[b.key].fmt(b.rest)} <span className="text-muted">over {n(b.restCalls, "call")}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-1 text-[11px] text-muted">{data.rules.topRule} What they do is shown to read, not as a target.</p>
          </div>
          <p className="text-[11px] text-muted">Counted from {n(data.calls, "analyzed call")} you can open, not judged by AI. Calls hidden from you are left out.</p>
        </div>
      )}
    </section>
  );
}
