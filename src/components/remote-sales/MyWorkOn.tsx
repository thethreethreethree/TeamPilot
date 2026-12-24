"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SECTIONS } from "@/lib/coach/pitchScore/rubric";
import type { PeriodAggregate } from "@/lib/coach/pitchScore/aggregate";
import { myPriorities, type WorkOn } from "@/lib/coach/remote/profile";

/**
 * "What I need to work on" (Coaching mode edits PDF, 2026-12-20): the door-to-door manager board's "What the team needs
 * to work on" cards, same look, over the rep's own scored calls — on the Profile (in place of Doing well / Coaching
 * focus) and at the bottom of Coaching's Recordings. The rule is profile.ts's myPriorities; nothing here is generated.
 */
const pct = (r: number) => `${Math.round(r * 100)}%`;

export function WorkOnCards({ priorities }: { priorities: WorkOn[] }) {
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-3">
      {priorities.map((p) => {
        const [top, ...rest] = p.items;
        return (
          <div key={p.sectionId} className="rounded-lg border border-ember-400/30 bg-ember-400/[0.06] p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-brand">
              Priority {p.rank} · {p.sectionLabel}
            </p>
            <p className="mt-1 text-[13px] font-semibold text-primary">{top ? top.label : p.sectionLabel}</p>
            <p className="mt-1 text-[11px] text-secondary leading-relaxed">
              {top
                ? `Missed on ${pct(top.missedRate)} of your calls${top.partialRate > 0 ? `, part done on ${pct(top.partialRate)}` : ""} (of ${top.gradedIn} graded), worth ${top.maxPoints}.`
                : "No single item stands out; the points are spread across the section."}
              {rest.length > 0 && ` Also: ${rest.map((e) => `${e.label} (missed ${pct(e.missedRate)})`).join(", ")}.`}
            </p>
            <div className="mt-2 flex items-baseline justify-between gap-2 text-[11px]">
              <span className="text-muted tabular-nums">
                Your avg {p.mine} / {p.max}
              </span>
              <span className="font-semibold text-red-600 dark:text-red-400 tabular-nums">{p.pointsLeft} pts/call left</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The section for an aggregate already loaded (the Profile's period). */
export function MyWorkOn({ aggregate, note }: { aggregate: PeriodAggregate; note?: string }) {
  const priorities = aggregate.counted > 0 ? myPriorities(SECTIONS, aggregate.sectionAverages, aggregate.elementStats) : [];
  return (
    <section aria-label="What I need to work on" className="rounded-lg border border-default bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-primary">What I need to work on</h2>
        <p className="text-[11px] text-muted">{note ?? "From your scored calls"}</p>
      </div>
      {aggregate.counted === 0 ? (
        <p className="mt-2 text-xs text-muted">No counted calls in this period yet. Your three priorities appear once one of your calls is scored and counts.</p>
      ) : priorities.length === 0 ? (
        <p className="mt-2 text-xs text-muted">Every section is at full points in this period. Nothing to win back.</p>
      ) : (
        <WorkOnCards priorities={priorities} />
      )}
    </section>
  );
}

/** The same section, reading the last 30 days itself (Coaching's Recordings). A failed read says so. */
export function MyWorkOnLoader() {
  const [aggregate, setAggregate] = useState<PeriodAggregate | null | undefined>(undefined);
  // Try again shows Loading and reads once more (2026-12-24 sweep: the line said to reload).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/sales-session/pitch-score/breakdown?period=month&module=remote_sales", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { aggregate: PeriodAggregate }) => live && setAggregate(j.aggregate))
      .catch(() => live && setAggregate(null));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (aggregate === undefined) return <p className="rounded-lg border border-default bg-surface p-4 text-xs text-muted">Loading what you need to work on…</p>;
  if (aggregate === null)
    return (
      <LoadFailedLine
        onRetry={() => {
          setAggregate(undefined);
          setAttempt((n) => n + 1);
        }}
        className="rounded-lg border border-default bg-surface p-4 text-xs text-amber-700 dark:text-amber-300">
        Couldn&apos;t load what you need to work on.
      </LoadFailedLine>
    );
  return <MyWorkOn aggregate={aggregate} note="From your scored calls · last 30 days" />;
}
