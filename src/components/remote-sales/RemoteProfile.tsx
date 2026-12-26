"use client";

import { Fragment, useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { ChevronDown, UserRound } from "lucide-react";
import { Collapsible } from "@/components/ui/Collapsible";
import { MyWorkOn } from "@/components/remote-sales/MyWorkOn";
import { SECTIONS } from "@/lib/coach/pitchScore/rubric";
import type { PeriodAggregate } from "@/lib/coach/pitchScore/aggregate";
import { closeRate, isGreen, profileHighlights } from "@/lib/coach/remote/profile";

/**
 * Remote Sales → Profile, the first page of Coaching mode (founder revision 2026-12-13). The door-to-door rep profile
 * without its door-only tiles (doors knocked, door → presentation), over the rep's own phone and video calls:
 * scored calls, sold, close rate, the score averages, the rubric sections, and what they do well / should work on —
 * read from the same breakdown route the Sales Coach boards use (module=remote_sales), so the numbers agree.
 * Green follows profile.ts's stated rule. A failed load says so; a period with no counted call says so, never zeros.
 *
 * Coaching mode edits PDF (2026-12-20), nothing deleted: a Day period (the last 24 hours, as the route defines it); the
 * avg base, bonus and violations tiles fold into "More averages", closed by default; each rubric section opens to its
 * items (the call page's Base by section, over the period); and "What I need to work on" takes Doing well / Coaching
 * focus's place, which fold into their own closed row.
 */
const PERIODS = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
  ["all", "All time"],
] as const;
type Period = (typeof PERIODS)[number][0];
type Wire = { aggregate: PeriodAggregate; outcomes?: { sold: number; withOutcome: number }; capped?: boolean };

const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "green" | "red" }) {
  const cls = tone === "green" ? "text-emerald-600 dark:text-emerald-400" : tone === "red" ? "text-red-600 dark:text-red-400" : "text-primary";
  return (
    <div className="rounded-lg border border-default bg-surface p-3">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${cls}`}>{value}</p>
      {sub && <p className="text-[10px] text-muted">{sub}</p>}
    </div>
  );
}

export function RemoteProfile() {
  const [period, setPeriod] = useState<Period>("month");
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again reads the period once more (2026-12-24 sweep: the line said to reload).
  const [attempt, setAttempt] = useState(0);
  const [openSection, setOpenSection] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setWire(null);
    setFailed(false);
    fetch(`/api/coach/sales-session/pitch-score/breakdown?period=${period}&module=remote_sales`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Wire) => live && setWire(j))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [period, attempt]);

  const a = wire?.aggregate;
  const none = !a || a.counted === 0;
  const outcomes = wire?.outcomes ?? { sold: 0, withOutcome: 0 };
  const rate = closeRate(outcomes);
  const { well, focus } = a ? profileHighlights(a.elementStats) : { well: [], focus: [] };

  return (
    <section aria-label="Your profile" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
          <UserRound className="h-4 w-4 text-brand" aria-hidden /> Your profile
        </h2>
        <div role="group" aria-label="Period" className="inline-flex flex-wrap overflow-hidden rounded-lg border border-default text-xs">
          {PERIODS.map(([p, w]) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)} className={`px-2.5 py-1 ${period === p ? "bg-brand/15 font-semibold text-primary" : "text-secondary"}`}>
              {w}
            </button>
          ))}
        </div>
      </div>

      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="rounded-xl border border-default bg-surface p-4 text-xs text-secondary">Couldn&apos;t load your profile.</LoadFailedLine>
      ) : !wire ? (
        <p className="rounded-xl border border-default bg-surface p-4 text-xs text-muted">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Calls scored" value={String(a!.pitchesTotal)} sub={a!.notCounted ? `${a!.counted} counted` : undefined} />
            <Tile label="Sold" value={String(outcomes.sold)} tone={outcomes.sold > 0 ? "green" : undefined} />
            <Tile label="Close rate" value={pct(rate)} sub={rate === null ? "no call outcomes yet" : `of ${outcomes.withOutcome} with an outcome`} />
            <Tile label="Best score" value={a!.bestPitchScore === null ? "—" : String(a!.bestPitchScore)} tone={a!.bestPitchScore !== null && isGreen(a!.bestPitchScore, 100) ? "green" : undefined} />
          </div>
          {none ? (
            <p className="text-xs text-muted">No counted calls in this period yet, so there are no averages. They appear once one of your calls is scored and counts.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile label="Avg pitch score" value={String(a!.avgPitchScore)} sub={`from ${a!.counted} ${a!.counted === 1 ? "call" : "calls"}`} tone={isGreen(a!.avgPitchScore, 100) ? "green" : undefined} />
              </div>
              <Collapsible label="More averages">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Tile label="Avg base" value={String(a!.avgBase)} sub="of 100" tone={isGreen(a!.avgBase, 100) ? "green" : undefined} />
                <Tile label="Avg bonus" value={a!.avgBonus > 0 ? `+${a!.avgBonus}` : String(a!.avgBonus)} sub="of 30 cap" tone={a!.avgBonus > 0 ? "green" : undefined} />
                <Tile label="Avg violations" value={a!.avgViolations > 0 ? `−${a!.avgViolations}` : "0"} sub="per call" tone={a!.avgViolations > 0 ? "red" : "green"} />
              </div>
              </Collapsible>
              <div className="rounded-xl border border-default bg-surface p-4">
                <h3 className="text-xs font-semibold text-primary">Rubric sections</h3>
                <div className="mt-2 space-y-2">
                  {SECTIONS.map((s) => {
                    const mine = a!.sectionAverages[s.id] ?? 0;
                    const green = isGreen(mine, s.maxPoints);
                    const open = openSection === s.id;
                    const items = a!.elementStats.filter((e) => e.section === s.id);
                    return (
                      <Fragment key={s.id}>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-controls={`profile-section-${s.id}`}
                          onClick={() => setOpenSection(open ? null : s.id)}
                          className="flex w-28 shrink-0 items-center gap-1 rounded text-left text-xs text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          <ChevronDown className={`h-3 w-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} aria-hidden />
                          {s.label}
                        </button>
                        <div className="h-1.5 flex-1 rounded-full bg-base" role="meter" aria-label={`${s.label}: ${Math.round(mine * 10) / 10} of ${s.maxPoints}`} aria-valuemin={0} aria-valuemax={s.maxPoints} aria-valuenow={mine}>
                          <div className={`h-1.5 rounded-full ${green ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${Math.min(100, (mine / s.maxPoints) * 100)}%` }} />
                        </div>
                        <p className={`w-16 shrink-0 text-right text-xs tabular-nums ${green ? "text-emerald-600 dark:text-emerald-400" : "text-primary"}`}>
                          {Math.round(mine * 10) / 10}
                          <span className="text-muted"> / {s.maxPoints}</span>
                        </p>
                      </div>
                      {open && (
                        <ul id={`profile-section-${s.id}`} aria-label={`${s.label} items`} className="ml-4 divide-y divide-default rounded-lg border border-default">
                          {items.length === 0 ? (
                            <li className="px-3 py-2 text-xs text-muted">No item in this section was graded on your counted calls this period.</li>
                          ) : (
                            items.map((e) => (
                              <li key={e.elementId} className="flex items-start justify-between gap-3 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-primary">{e.label}</p>
                                  <p className="text-[11px] text-muted">
                                    hit {pct(e.hitRate)}
                                    {e.partialRate > 0 ? ` · part done ${pct(e.partialRate)}` : ""} · missed {pct(e.missedRate)} · of {e.gradedIn} graded
                                  </p>
                                </div>
                                <p className={`shrink-0 text-xs tabular-nums ${isGreen(e.avgPoints, e.maxPoints) ? "text-emerald-600 dark:text-emerald-400" : "text-primary"}`}>
                                  {e.avgPoints}
                                  <span className="text-muted"> / {e.maxPoints}</span>
                                </p>
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                      </Fragment>
                    );
                  })}
                </div>
                <p className="mt-2 text-[10px] text-muted">Green means 70% of the section&apos;s points or more. Select a section to see its items.</p>
              </div>
              <MyWorkOn aggregate={a!} />
              <Collapsible label="Doing well and coaching focus">
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-emerald-300/60 bg-emerald-50/40 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">Doing well</p>
                  {well.length ? (
                    <ul className="mt-1 space-y-1">{well.map((e) => <li key={e.elementId} className="text-xs text-secondary">{e.label} <span className="text-muted">· hit {pct(e.hitRate)} of calls</span></li>)}</ul>
                  ) : (
                    <p className="mt-1 text-xs text-muted">Nothing hit 70% of the time yet (over 2+ scored calls).</p>
                  )}
                </div>
                <div className="rounded-xl border border-ember-400/30 bg-ember-400/[0.06] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-brand">Coaching focus</p>
                  {focus.length ? (
                    <ul className="mt-1 space-y-1">{focus.map((e) => <li key={e.elementId} className="text-xs text-secondary">{e.label} <span className="text-muted">· missed {pct(e.missedRate)} of calls, worth {e.maxPoints}</span></li>)}</ul>
                  ) : (
                    <p className="mt-1 text-xs text-muted">Nothing missed half the time or more (over 2+ scored calls).</p>
                  )}
                </div>
              </div>
              </Collapsible>
            </>
          )}
          {wire.capped && <p className="text-[11px] text-muted">Read from your newest 900 scored calls in this period.</p>}
        </>
      )}
    </section>
  );
}
