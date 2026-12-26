"use client";

import { withTeam } from "@/lib/coach/remote/teamQuery";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Radar } from "lucide-react";
import type { Coverage } from "@/lib/coach/remote/coverageShare";
import { MIN_CALLS } from "@/lib/coach/remote/coverageShare";
import { MIN_EACH, MIN_GAP, type TalkRecommendation } from "@/lib/coach/remote/talkRecommendations";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Remote Sales → Coaching → What the team's calls cover (2026-11-25; Gong ledger F10.11). For managers: over 7, 30 or 90
 * days of phone/video calls they may open, the share of calls each tracker fired on and each topic the AI read named,
 * and (Phase 23) the average minutes a call spent on each topic when it came up.
 * Each row opens those calls on Search (same period). Below MIN_CALLS calls no share is shown — a percentage of three
 * calls says nothing. Renders nothing for a rep (the route is manager-only).
 */
// C-CI-66: `rep` the person the shares are narrowed to; `reps` who can be picked; `top` the top performers' minutes per topic.
type Resp = Coverage & { recommendations?: TalkRecommendation[]; days: number; since: string; rep?: string | null; reps?: Array<{ id: string; name: string }>; top?: { reps: number; topics: Array<{ topic: string; timed: number; avgMs: number | null }> } | null };
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Phase 23 (F10.11): a topic's average time when discussed — "under 1 min", "2.5 min", "12 min". */
export const minutes = (ms: number) => (ms < 60_000 ? "under 1 min" : ms < 600_000 ? `${(Math.round(ms / 6_000) / 10).toFixed(1).replace(/\.0$/, "")} min` : `${Math.round(ms / 60_000)} min`);

function Bar({ label, href, calls, total, share, muted, extra }: { label: string; href: string; calls: number; total: number; share: number; muted?: boolean; extra?: string }) {
  return (
    <li className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 text-xs">
      <Link href={href} className={`truncate hover:underline ${muted ? "text-muted" : "text-primary"}`} title={label}>
        {label}
      </Link>
      <span className="h-2 overflow-hidden rounded-full bg-base" aria-hidden>
        <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(share * 100, calls ? 2 : 0)}%` }} />
      </span>
      <span className="tabular-nums text-secondary">
        {pct(share)} <span className="text-muted">· {calls} of {total}{extra ? ` · ${extra}` : ""}</span>
      </span>
    </li>
  );
}


export function TeamCoverage({ team }: { team?: string } = {}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Resp | null>(null);
  const [state, setState] = useState<"loading" | "hidden" | "failed" | "ok">("loading");
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  const [rep, setRep] = useState("");

  useEffect(() => {
    let live = true;
    setState("loading");
    fetch(withTeam(`/api/coach/remote/coverage?days=${days}${rep ? `&rep=${rep}` : ""}`, team), { cache: "no-store" })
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
  }, [days, team, rep, attempt]);

  if (state === "hidden") return null;
  const from = data ? data.since.slice(0, 10) : "";
  // Search opens the same calls: narrowed to the rep when one is picked.
  const who = rep ? `&rep=${encodeURIComponent(rep)}` : "";
  const topMs = new Map((data?.top?.topics ?? []).filter((t) => t.avgMs !== null && t.timed > 0).map((t) => [t.topic, t.avgMs!]));
  return (
    <section aria-label="What the team's calls cover" className="rounded-xl border border-default bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Radar className="h-4 w-4 text-brand" aria-hidden /> What the team&apos;s calls cover
        </h2>
        {(data?.reps?.length ?? 0) > 1 && (
          <select value={rep} onChange={(e) => setRep(e.currentTarget.value)} aria-label="Whose calls" className="ml-auto rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
            <option value="">The team</option>
            {data!.reps!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default">
          {([7, 30, 90] as const).map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={`px-2.5 py-1 text-xs ${days === d ? "bg-brand/15 font-semibold text-primary" : "text-secondary hover:text-primary"}`}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {state === "loading" ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…
        </p>
      ) : state === "failed" || !data ? (
        <LoadFailedLine onRetry={() => { setState("loading"); setAttempt((n) => n + 1); }} className="mt-3 text-xs text-muted">Couldn&apos;t load what the team&apos;s calls cover.</LoadFailedLine>
      ) : !data.enough ? (
        <p className="mt-3 text-xs text-secondary">
          {data.calls === 0 ? "No finished phone or video calls" : `Only ${data.calls} finished phone or video ${data.calls === 1 ? "call" : "calls"}`} in the last {data.days} days.
          Shares appear from {MIN_CALLS} calls — a percentage of fewer says little.
        </p>
      ) : (
        <>
        {/* C-CI-75: talk more / less, from which trackers came up on calls that sold. A pattern, said as one. */}
        {data.recommendations && data.recommendations.length > 0 && (
          <section aria-label="What goes with a sale" className="mt-3 rounded-lg border border-default bg-base p-3">
            <h3 className="text-xs font-semibold text-primary">What goes with a sale</h3>
            <ul className="mt-1.5 space-y-1 text-xs">
              {data.recommendations.map((r) => (
                <li key={r.trackerId}>
                  <span className={`font-semibold ${r.direction === "more" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                    Talk {r.direction} about {r.name}.
                  </span>{" "}
                  <span className="text-secondary">
                    Calls where it came up sold {pct(r.soldWith)}; without it, {pct(r.soldWithout)} ({r.withCalls} and {r.withoutCalls} calls with a sale or no sale marked).
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] text-muted">A pattern in your team&apos;s calls, not proof of cause. Shown from {MIN_EACH} calls on each side and a {Math.round(MIN_GAP * 100)}-point gap.</p>
          </section>
        )}
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold text-primary">Trackers</h3>
            <p className="text-[11px] text-muted">Share of calls each tracker fired on.</p>
            {data.trackers.length === 0 ? (
              <p className="mt-2 text-xs text-secondary">
                No trackers yet. <Link href="/dashboard/remote-sales/trackers" className="text-primary underline-offset-2 hover:underline">Set one up</Link> to see how often the team says it.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {data.trackers.map((t) => (
                  t.enough === false ? (
                    <li key={t.id} className="text-xs text-muted">
                      {t.active ? t.name : `${t.name} (retired)`}: {t.of === 0 ? "no calls it listens to in this period" : `only ${t.of} ${t.of === 1 ? "call" : "calls"} it listens to — too few for a share`}
                    </li>
                  ) : (
                    <Bar key={t.id} label={t.active ? t.name : `${t.name} (retired)`} muted={!t.active} href={`/dashboard/remote-sales/search?tracker=${encodeURIComponent(t.id)}&from=${from}${who}`} calls={t.calls} total={t.of ?? data.calls} share={t.share} />
                  )
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="text-xs font-semibold text-primary">Topics</h3>
            <p className="text-[11px] text-muted">Share of calls whose AI read named each topic (top 10).</p>
            {data.topics.length === 0 ? (
              <p className="mt-2 text-xs text-secondary">No topics read from these calls yet.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {data.topics.map((t) => (
                  <Bar key={t.topic} label={t.topic} href={`/dashboard/remote-sales/search?topic=${encodeURIComponent(t.topic)}&from=${from}${who}`} calls={t.calls} total={data.calls} share={t.share} extra={[t.avgMs !== null && t.timed > 0 ? `~${minutes(t.avgMs)} a call` : null, topMs.has(t.topic) ? `top performers ~${minutes(topMs.get(t.topic)!)}` : null].filter(Boolean).join(" · ") || undefined} />
                ))}
              </ul>
            )}
            {data.topics.length > 0 && (
              <p className="mt-2 text-[11px] text-muted">
                {data.timedCalls > 0
                  ? `Minutes: the average time a call spent on the topic when it came up, from the ${data.timedCalls} of ${data.calls} calls read since topic times began (5 December 2026).`
                  : "Minutes per topic start with calls read from 5 December 2026 — none in this period yet."}
                {data.top && topMs.size > 0 && ` Top performers (${data.top.reps} ${data.top.reps === 1 ? "person" : "people"}): the top quarter of your reps by call score in this period; their minutes are over their own calls — to read, not a target.`}
              </p>
            )}
          </div>
        </div>
        </>
      )}
      {state === "ok" && data?.enough && (
        <p className="mt-3 text-[11px] text-muted">
          Out of {data.calls} finished calls you can open. Search finds a topic by its words, so a topic&apos;s link can show a few
          more calls (“price” also finds “pricing”).
        </p>
      )}
    </section>
  );
}
