"use client";

import { useCallback, useEffect, useState } from "react";
import { OUTCOME_TONE_CLASS } from "@/lib/coach/v5/outcomeLabels";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { mmss, type FieldAverages } from "@/lib/coach/doorlog/pitchLines";

/**
 * Pitch Performance (Macro Mode — renamed from "Report Card", founder spec 2026-08-19). The recordings list:
 * each pitch shows its after-pitch summary + outcome (Sold / Go Back / Not Interested…) and drills into the full
 * per-pitch analysis. The Day/Week/Month/All-Time tabs and the macro pattern summary MOVED to Today's Metrics —
 * this surface is purely the record of pitches. Read-only; a load error is honest, never a false "no pitches".
 */

// Colors from the one outcome-tone rule (F26.10, 2026-11-25): Sold green, Not interested amber, the rest neutral.
// Go Back keeps the brand accent: it is the door's "come back later", an open opportunity.
const OUTCOME_BADGE: Record<string, { label: string; cls: string }> = {
  sold: { label: "Sold", cls: OUTCOME_TONE_CLASS.positive },
  go_back: { label: "Go Back", cls: "bg-ember-400/15 text-brand" },
  non_decision_maker: { label: "Non-DM", cls: OUTCOME_TONE_CLASS.neutral },
  not_interested: { label: "Not Int.", cls: OUTCOME_TONE_CLASS.caution },
  no_answer: { label: "No Answer", cls: OUTCOME_TONE_CLASS.neutral },
};

type Pitch = {
  id: string;
  name: string;
  status: string;
  recordedAt: string;
  outcome: string;
  summary: string | null;
};

export function PitchPerformance() {
  const [pitches, setPitches] = useState<Pitch[]>([]);
  const [doorStats, setDoorStats] = useState<FieldAverages | null>(null);
  const [capped, setCapped] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      // The pitch list is not period-scoped (it's the full recording history); the API's period param only
      // shapes the pattern summary, which now lives on Today's Metrics — so we don't pass one here.
      const res = await fetch(`/api/coach/sales-session/report-card`);
      if (res.ok) {
        const d = await res.json();
        setPitches(d.pitches ?? []);
        setDoorStats(d.doorStats ?? null);
        setCapped(d.capped === true);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 max-w-2xl mx-auto w-full">
      <h1 className="text-xl font-bold text-primary">Pitch Performance</h1>
      <p className="text-xs text-muted mb-5">Your recorded pitches and their after-pitch summary.</p>

      {error ? (
        <div role="alert" className="glass-card p-5 border border-red-500/30">
          <p className="text-sm text-red-600 dark:text-red-300">
            Couldn&apos;t load your pitches — this is an error, not an empty history. Check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 text-sm font-semibold text-brand hover:underline"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="flex items-center gap-2 text-xs text-muted py-12 justify-center">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : pitches.length === 0 ? (
        <p className="text-sm text-muted">
          No pitches recorded yet. Record a pitch from the Door Log and its after-pitch summary shows up here.
        </p>
      ) : (
        <>
        {doorStats && <DoorAverages a={doorStats} />}
        <ul className="space-y-2">
          {pitches.map((p) => {
            const badge = OUTCOME_BADGE[p.outcome] ?? { label: p.outcome, cls: "bg-surface text-muted" };
            return (
              <li key={p.id}>
                <Link
                  href={`/dashboard/sales-coach/doors/report-card/${p.id}`}
                  className="glass-card p-3.5 flex items-start justify-between gap-3 hover:border-strong transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm text-primary truncate">{p.name}</div>
                    <div className="text-[11px] text-muted mb-1">
                      {new Date(p.recordedAt).toLocaleString()}
                      {p.status !== "complete" && (
                        <span className="ml-2 text-brand">
                          {p.status === "failed" ? "processing failed" : "processing…"}
                        </span>
                      )}
                    </div>
                    {/* The after-pitch summary inline — the recording's content (founder spec 2026-08-19). */}
                    {p.summary ? (
                      <p className="text-xs text-secondary leading-relaxed line-clamp-2">{p.summary}</p>
                    ) : p.status === "complete" ? null : (
                      <p className="text-xs text-muted italic">Summary appears once processing finishes.</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[11px] font-semibold px-2 py-1 rounded-md ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted shrink-0 mt-0.5" aria-hidden />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
        {capped && (
          <p className="mt-3 text-xs text-muted">Showing your newest {pitches.length} recordings. Older ones are kept but not listed here.</p>
        )}
        </>
      )}
    </div>
  );
}

/** RSS Phase 25 (F10.14): the last 30 days at the door. Each time says how many pitches it rests on; no target is
 *  shown (benchmarks come from this team's own pitches once there are enough, docs/rss 04). */
function DoorAverages({ a }: { a: FieldAverages }) {
  const time = (ms: number | null, from: number) => (ms === null ? "—" : `${mmss(ms)}`) + (ms === null ? "" : ` · ${from} pitch${from === 1 ? "" : "es"}`);
  const rows: Array<[string, string]> = [
    ["First question, on average", time(a.avgFirstQuestionMs, a.firstQuestionFrom)],
    ["Pitch started, on average", time(a.avgPitchStartMs, a.pitchStartFrom)],
    ["Objections per pitch", a.avgObjections === null ? "—" : String(a.avgObjections)],
    ["Close attempts per pitch", a.avgCloseAttempts === null ? "—" : String(a.avgCloseAttempts)],
    ["Pitches with a close attempt", a.closeAskedShare === null ? "—" : `${Math.round(a.closeAskedShare * 100)}%`],
  ];
  // Talk numbers (door conversation, 2026-12-06): averaged only over pitches where the read named the rep, and says how many.
  const t = a.talk;
  const of = t ? ` · ${t.talkFrom} pitch${t.talkFrom === 1 ? "" : "es"}` : "";
  if (t) {
    rows.push(
      ["Rep talk share (time)", t.repShare === null ? "—" : `${Math.round(t.repShare * 100)}%${of}`],
      ["Longest rep monologue", `${mmss(t.longestMonologueMs)}${of}`],
      ["Longest customer story", `${mmss(t.longestStoryMs)}${of}`],
      ["Patience", t.patienceMs === null ? "—" : `${(t.patienceMs / 1000).toFixed(1)} s${of}`],
    );
  }
  return (
    <div className="glass-card p-4 mb-4">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-secondary mb-3">At the door · last 30 days</h2>
      <dl className="space-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 text-sm">
            <dt className="text-secondary">{k}</dt>
            <dd className="text-primary tabular-nums text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted mt-3">
        From {a.pitches} analyzed pitch{a.pitches === 1 ? "" : "es"}. Times are from when the recording started.
      </p>
    </div>
  );
}
