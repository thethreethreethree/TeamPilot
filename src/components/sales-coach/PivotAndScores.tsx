"use client";

import { useEffect, useState } from "react";
import {
  TrendingUp,
  TrendingDown,
  Loader2,
  ChevronDown,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Swords,
  Tag,
} from "lucide-react";
import { ExpertOnly } from "@/components/experience/ExpertOnly";
import { Collapsible } from "@/components/ui/Collapsible";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { busyRunSentence, comesBackSentence, lostRunEndsAt, markLost, startLostRun } from "@/lib/http/lostAnswer";
import { clearHold, readHold, saveHold } from "@/lib/http/heldRunStore";
import { SCORES_MAX_S } from "@/lib/http/webRunWindows";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * PivotAndScores — the two additions the founder asked to append to the summary
 * surfaces (2026-07-07): the bidirectional PIVOT MOMENT and the after-pitch-style
 * SCORES. ONE shared component (§A13 — author the space once; §A21 — same feature,
 * same everywhere) so the Summarize panel and the Conversation-summary card render
 * identical logic + structure.
 *
 * §A18 privacy: the pivot is a manager-visible observation (passed in as a prop,
 * read from the manager-visible summary event). The SCORES are the rep's PRIVATE
 * self-assessment — this component fetches them from the OWNER-ONLY
 * /summary-scores endpoint, which returns 403 to a manager. On 403 the whole
 * scores section renders NOTHING (a manager viewing a rep's session sees the
 * pivot but never the scores). Types are declared locally because the engines
 * are `server-only` and cannot be imported into a client component.
 */

// §A13 — the shapes come from the single shared source (summaryTypes), not a
// client-local re-declaration. Re-exported so the surfaces that render this
// component (SessionCoachTools, the session page) can keep importing from here.
import type {
  MomentKind,
  MomentSentiment,
  SalesMoment,
  PivotMoment,
  ScoreCategory,
  SalesIntel,
} from "@/lib/coach/v5/summaryTypes";
export type {
  SalesMoment,
  PivotMoment,
  SalesIntel,
} from "@/lib/coach/v5/summaryTypes";

type ScoresResult =
  // stored: read from the call's saved After Pitch; otherwise scored fresh and saved nowhere (cross-exam round 60).
  | { state: "ok"; scores: ScoreCategory[]; hasSignal: boolean; rubricOff?: boolean; stored?: boolean }
  | { state: "forbidden" } // §A18 — caller is not the owner (or not a sales call): nothing to show
  | { state: "refused"; message: string } // the route said why, in a sentence
  | { state: "held"; busy: boolean; until: number; stopped?: boolean } // the answer was lost, or a run is already going
  | { state: "freed" }; // a lost run has had time to finish

export const SCORES_HELD_LOST =
  "Your scores did not come back and may still be being worked out, so they are not asked for again until that run has had time to finish, and nothing is paid for twice.";
export const SCORES_HELD_BUSY =
  "Your scores for this call are already being worked out, so they are not asked for again until that run has had time to finish, and nothing is paid for twice.";
// Review round 47: a 504 or 408 is the platform stopping the run before it let go of its claim, which stays until it
// goes stale; freed at once, the next mount only got the busy answer.
export const SCORES_HELD_STOPPED =
  "Scoring this call stopped before it finished, so your scores are not asked for again until the server has let go of that run, and nothing is paid for twice.";
export const SCORES_FREED =
  "Your scores did not come back here, and that run has had time to finish, and they aren't saved, so you can ask for them again.";

// Module-level per-session cache so the two on-page instances (Summarize panel +
// Conversation-summary card) share ONE owner-gated fetch instead of each firing
// its own LLM scoring call. Keyed by sessionId; holds the in-flight promise.
const scoresCache = new Map<string, Promise<ScoresResult>>();
/**
 * A scoring run whose answer was lost, or that the route says is already going (sweep 2026-12-26). These scores are
 * scored fresh and never stored when the call has no After Pitch, so the panel mounting again (a remount, the second
 * instance, a return to the page) paid for the whole run again while the first was still on its way. Until the route's
 * maxDuration plus the margin has passed since the press, a mount shows the held line and asks for nothing.
 */
const scoresHolds = new Map<string, { busy: boolean; until: number; stopped?: boolean }>();
/**
 * The same holds, kept in this tab's sessionStorage (review round 49): the map above is lost on a reload, and a reload
 * inside the hold paid for the whole run again. These scores are never read back, so a kept hold is only its end.
 */
export const SCORES_HOLD_SCOPE = "summary-scores";
function heldScores(sessionId: string): { busy: boolean; until: number; stopped?: boolean } | null {
  const inTab = scoresHolds.get(sessionId);
  if (inTab) return inTab;
  const kept = readHold(SCORES_HOLD_SCOPE, sessionId);
  return kept ? { busy: kept.busy === true, until: kept.endsAt, ...(kept.stopped ? { stopped: true } : {}) } : null;
}

function fetchScores(sessionId: string): Promise<ScoresResult> {
  const hold = heldScores(sessionId);
  if (hold) {
    if (Date.now() < hold.until) return Promise.resolve({ state: "held", ...hold });
    scoresHolds.delete(sessionId);
    clearHold(SCORES_HOLD_SCOPE, sessionId);
  }
  const cached = scoresCache.get(sessionId);
  if (cached) return cached;
  const p = (async (): Promise<ScoresResult> => {
    const run = startLostRun(SCORES_MAX_S);
    let res: Response | null = null;
    let d: { scores?: unknown; hasSignal?: unknown; rubricOff?: unknown; stored?: unknown; error?: unknown; status?: unknown } | null = null;
    try {
      res = await fetch(`/api/coach/sales-session/${sessionId}/summary-scores`, { method: "POST" });
      d = await res.json().catch(() => null);
    } catch {
      res = null;
    }
    if (res?.status === 403) return { state: "forbidden" };
    const busy = res ? busyRunSentence(res.status, d) !== null : false;
    if (!res || (res.ok && !d) || (!res.ok && answerMayHaveLanded(res.status, d)) || busy) {
      const lost = busy ? run : markLost(run, res?.status ?? null);
      if (lost.stopped) return { state: "freed" };
      // A timeout (504/408) is held until the run's claim goes stale: markLost lengthens its window (review round 48).
      const held = lost.timedOut ? { busy: false, stopped: true, until: lostRunEndsAt(lost) } : { busy, until: lostRunEndsAt(lost) };
      scoresHolds.set(sessionId, held);
      saveHold(SCORES_HOLD_SCOPE, sessionId, { endsAt: held.until, ...(held.busy ? { busy: true } : {}), ...("stopped" in held ? { stopped: true } : {}) });
      return { state: "held", ...held };
    }
    if (!res.ok) {
      // Not a sales call: there are no scores to show here, as before.
      if (d?.status === "not-a-sales-call") return { state: "forbidden" };
      return { state: "refused", message: typeof d?.error === "string" && d.error.trim() ? d.error.trim() : "Couldn't load the scores. Try again." };
    }
    return {
      state: "ok",
      scores: Array.isArray(d?.scores) ? (d.scores as ScoreCategory[]) : [],
      hasSignal: !!d?.hasSignal,
      rubricOff: d?.rubricOff === true,
      stored: d?.stored === true,
    };
  })().then((r) => {
    // Cache only settled, meaningful results (ok / forbidden). A refusal must NOT stick — otherwise one failed fetch
    // would hide the owner's scores until a full page reload — and a held or freed run is decided by scoresHolds.
    if (r.state !== "ok" && r.state !== "forbidden") scoresCache.delete(sessionId);
    return r;
  });
  scoresCache.set(sessionId, p);
  return p;
}

export function PivotAndScores({
  sessionId,
  pivot,
  moments = [],
  intel = null,
  collapseScores = false,
}: {
  sessionId: string;
  pivot: PivotMoment | null;
  moments?: SalesMoment[];
  intel?: SalesIntel | null;
  /**
   * Coaching mode's call page (founder edits 2026-12-18: "take the yellow out since it is already in a different
   * section" — the Pitch Score's Delivery rows carry the same reads). Kept, collapsed.
   */
  collapseScores?: boolean;
}) {
  return (
    <div className="mt-4 space-y-4">
      {/* Conversation Timeline — the hero visual (founder 2026-07-07): the whole
          arc (opener → objection → breakdown → close), breakdown highlighted, with
          the customer-sentiment direction per moment. Above the pivot. */}
      {moments.length > 0 && <MomentsTimeline moments={moments} />}
      {pivot && <PivotCard pivot={pivot} />}
      {/* Conversation intelligence — competitors named + topics discussed
          (manager-visible observation, founder 2026-07-07). */}
      {intel && (intel.competitors.length > 0 || intel.topics.length > 0) && (
        <IntelSection intel={intel} />
      )}
      {collapseScores ? (
        <Collapsible label="Your scores">
          <ScoresSection sessionId={sessionId} />
        </Collapsible>
      ) : (
        <ScoresSection sessionId={sessionId} />
      )}
    </div>
  );
}

const SENTIMENT_META: Record<
  MomentSentiment,
  { label: string; cls: string; Icon: typeof ArrowUpRight } | null
> = {
  warming: { label: "warming", cls: "text-emerald-400", Icon: ArrowUpRight },
  cooling: { label: "cooling", cls: "text-amber-400", Icon: ArrowDownRight },
  neutral: null,
};

function IntelSection({ intel }: { intel: SalesIntel }) {
  return (
    <div className="rounded-lg border border-default bg-surface p-3 space-y-2">
      {intel.competitors.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5">
            <Swords className="h-3.5 w-3.5 text-tertiary" aria-hidden />
            <h4 className="text-xs font-semibold text-primary">
              Competitors mentioned
            </h4>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {intel.competitors.map((c) => (
              <span
                key={c}
                className="rounded-full bg-amber-500/10 text-amber-300 text-[11px] px-2 py-0.5"
              >
                {c}
              </span>
            ))}
          </div>
        </div>
      )}
      {intel.topics.length > 0 && (
        <div>
          <div className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-tertiary" aria-hidden />
            <h4 className="text-xs font-semibold text-primary">
              Topics discussed
            </h4>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {intel.topics.map((t) => (
              <span
                key={t}
                className="rounded-full bg-surface-raised text-secondary text-[11px] px-2 py-0.5"
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const KIND_LABEL: Record<MomentKind, string> = {
  opener: "Opener",
  discovery: "Discovery",
  objection: "Objection",
  breakdown: "Breakdown",
  close: "Close",
  other: "Moment",
};

function MomentsTimeline({ moments }: { moments: SalesMoment[] }) {
  return (
    <div className="rounded-lg border border-default bg-surface p-3">
      <h4 className="text-xs font-semibold text-primary mb-3">
        Conversation timeline
      </h4>
      <ol className="relative border-l border-default ml-1.5 space-y-3">
        {moments.map((m, i) => (
          <li key={`${m.atSeq}-${i}`} className="ml-3">
            {/* node — amber + ring for the breakdown, muted dot otherwise */}
            <span
              className={`absolute -left-[5px] mt-1 h-2.5 w-2.5 rounded-full ${
                m.isBreakdown
                  ? "bg-amber-400 ring-2 ring-amber-400/30"
                  : "bg-ink-400 dark:bg-white/25"
              }`}
              aria-hidden
            />
            <div className="flex items-baseline gap-2 flex-wrap">
              {m.timestampLabel && (
                <span className="text-[11px] text-tertiary tabular-nums">
                  {m.timestampLabel}
                </span>
              )}
              <span
                className={`text-[11px] font-semibold ${
                  m.isBreakdown ? "text-amber-300" : "text-secondary"
                }`}
              >
                {m.isBreakdown && (
                  <AlertTriangle className="inline h-3 w-3 mr-0.5 -mt-0.5" />
                )}
                {KIND_LABEL[m.kind]} · {m.label}
              </span>
              {/* Customer-sentiment direction at this moment (founder 2026-07-07). */}
              {m.sentiment &&
                SENTIMENT_META[m.sentiment] &&
                (() => {
                  const s = SENTIMENT_META[m.sentiment]!;
                  return (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] ${s.cls}`}
                    >
                      <s.Icon className="h-3 w-3" aria-hidden />
                      {s.label}
                    </span>
                  );
                })()}
            </div>
            {m.customerLine && (
              <p className="text-[11px] text-secondary mt-1">
                <span className="text-tertiary">Customer:</span> “
                {m.customerLine}”
              </p>
            )}
            {m.repLine && (
              <p className="text-[11px] text-secondary">
                <span className="text-tertiary">You:</span> “{m.repLine}”
              </p>
            )}
            {m.note && (
              <p className="text-[11px] text-tertiary mt-0.5">{m.note}</p>
            )}
            {/* The breakdown's correction — the "what to say instead" box. */}
            {m.isBreakdown && m.correction && (
              <div className="mt-2 rounded-md border border-amber-500/25 bg-amber-500/[0.05] p-2">
                <p className="text-[11px] text-secondary">
                  <span className="text-amber-300 font-medium">
                    Try instead:{" "}
                  </span>
                  “{m.correction.correctLine}”
                </p>
                <ExpertOnly>
                  <p className="text-[11px] text-tertiary mt-0.5">
                    {m.correction.whyItWorks}
                  </p>
                </ExpertOnly>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PivotCard({ pivot }: { pivot: PivotMoment }) {
  const gained = pivot.direction === "gained";
  // Green when the rep won ground, amber when they lost it (matching the
  // burnt-amber "breakdown" language used on the After-Pitch surface).
  const tone = gained
    ? "border-emerald-500/30 bg-emerald-500/[0.04]"
    : "border-amber-500/30 bg-amber-500/[0.04]";
  const chip = gained
    ? "text-emerald-300 bg-emerald-500/10"
    : "text-amber-300 bg-amber-500/10";
  const Icon = gained ? TrendingUp : TrendingDown;

  return (
    <div className={`rounded-lg border p-3 ${tone}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip}`}
        >
          <Icon className="h-3 w-3" />
          Pivot moment · {gained ? "gained ground" : "lost ground"}
        </span>
        {pivot.timestampLabel && (
          <span className="text-[11px] text-tertiary tabular-nums">
            {pivot.timestampLabel}
          </span>
        )}
      </div>
      <p className="text-xs font-semibold text-primary mt-2">{pivot.label}</p>
      {(pivot.customerLine || pivot.repLine) && (
        <div className="mt-2 space-y-1">
          {pivot.customerLine && (
            <p className="text-[11px] text-secondary">
              <span className="text-tertiary">Customer:</span> “
              {pivot.customerLine}”
            </p>
          )}
          {pivot.repLine && (
            <p className="text-[11px] text-secondary">
              <span className="text-tertiary">You:</span> “{pivot.repLine}”
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-secondary leading-relaxed mt-2">
        {pivot.whatHappened}
      </p>
      <ExpertOnly>
        <p className="text-[11px] text-tertiary leading-relaxed mt-1">
          <span className="font-medium text-secondary">Why it mattered: </span>
          {pivot.whyItMattered}
        </p>
      </ExpertOnly>
    </div>
  );
}

function ScoresSection({ sessionId }: { sessionId: string }) {
  const [result, setResult] = useState<ScoresResult | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [asks, setAsks] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchScores(sessionId).then((r) => {
      if (!cancelled) setResult(r);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId, asks]);

  // A held run is freed, and said once, when the route's time plus the margin has passed since the press.
  const heldUntil = result?.state === "held" ? result.until : null;
  useEffect(() => {
    if (heldUntil === null) return;
    const t = setTimeout(() => setResult({ state: "freed" }), Math.max(0, heldUntil - Date.now()) + 250);
    return () => clearTimeout(t);
  }, [heldUntil]);

  const askAgain = () => {
    setResult(null);
    setAsks((n) => n + 1);
  };

  // §A18 — a non-owner (manager) gets 403; render NOTHING for scores.
  if (!result) {
    // Neutral loading text: a MANAGER also mounts this briefly before the 403
    // resolves to "forbidden" (→ nothing). "Loading your scores…" would wrongly
    // imply a manager has scores here (§A18 hygiene) — keep it generic.
    return (
      <div className="flex items-center gap-2 text-[11px] text-tertiary">
        <Loader2 className="h-3 w-3 animate-spin" /> Loading…
      </div>
    );
  }
  if (result.state === "forbidden") return null;
  if (result.state === "held") {
    return <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">{result.stopped ? `${SCORES_HELD_STOPPED} ${comesBackSentence(result.until)}` : result.busy ? SCORES_HELD_BUSY : SCORES_HELD_LOST}</p>;
  }
  if (result.state === "freed" || result.state === "refused") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <p role="alert" className="text-amber-700 dark:text-amber-300">{result.state === "freed" ? SCORES_FREED : result.message}</p>
        <button type="button" onClick={askAgain} className="rounded-lg border border-default px-2 py-0.5 text-primary hover:bg-surface-raised">
          {result.state === "freed" ? "Score this call" : "Try again"}
        </button>
      </div>
    );
  }
  if (result.rubricOff) {
    return (
      <p className="text-[11px] text-tertiary">
        No rubric scores: this call was started as one the rubric doesn&apos;t cover.
      </p>
    );
  }
  if (!result.hasSignal || result.scores.length === 0) {
    return (
      <p className="text-[11px] text-tertiary">
        Not enough of your side of the call to score yet.
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-default bg-surface p-3">
      {/* Cross-exam round 60: scores worked out fresh (no After Pitch) are a paid run saved nowhere, and a reload pays for
          them again, so they are marked while shown; scores read from the saved After Pitch are not. */}
      <UnsavedResult shown={!result.stored} />
      <div className="flex items-baseline gap-2">
        <h4 className="text-xs font-semibold text-primary">Your scores</h4>
        <span className="text-[11px] text-tertiary">Private to you</span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {result.scores.map((c) => (
          <div
            key={c.key}
            className="rounded-md bg-surface-raised px-1 py-2 text-center flex flex-col"
          >
            {/* Fixed 2-line label box so a wrapping label (e.g. "Talk / Listen")
                doesn't push its number off the shared baseline — §A21 parity with
                the After-Pitch score strip. */}
            <div className="text-[10px] uppercase tracking-wide text-tertiary leading-tight min-h-[1.6rem] flex items-center justify-center">
              {c.label}
            </div>
            <div className="text-sm font-semibold text-primary mt-1 tabular-nums">
              {c.display}
            </div>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setShowReview((v) => !v)}
        aria-expanded={showReview}
        className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:text-ember-400"
      >
        Score assessment review
        <ChevronDown
          className={`h-3 w-3 transition-transform ${showReview ? "rotate-180" : ""}`}
        />
      </button>
      {showReview && (
        <div className="mt-2 space-y-2 border-t border-default pt-2">
          {result.scores.map((c) => (
            <div key={c.key}>
              <p className="text-[11px] font-semibold text-secondary">
                {c.label} · {c.display}
                {c.computed && (
                  <span className="ml-1 text-tertiary font-normal">
                    (measured)
                  </span>
                )}
              </p>
              <ExpertOnly>
                <p className="text-[11px] text-tertiary leading-relaxed">
                  {c.rationale}
                </p>
                {c.citation && (
                  <p className="text-[11px] text-tertiary italic leading-relaxed">
                    “{c.citation}”
                  </p>
                )}
              </ExpertOnly>
            </div>
          ))}
          <p className="text-[10px] text-tertiary pt-1">
            A mirror of this one call against your own growth — not a ranking.
            Only you see these.
          </p>
        </div>
      )}
    </div>
  );
}
