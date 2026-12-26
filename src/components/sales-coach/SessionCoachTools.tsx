"use client";

import { PromptLibrary } from "@/components/remote-sales/PromptLibrary";
import { CALL_QUICK_START } from "@/lib/coach/remote/promptLibrary";
import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED, useLatestOnly } from "@/lib/hooks/useLatestOnly";
import {
  FileText,
  MessageCircleQuestion,
  Microscope,
  Loader2,
} from "lucide-react";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { CitedAnswer, citedPlainText, type Citation } from "@/components/sales-coach/CitedAnswer";
import { CopyAnswer } from "@/components/sales-coach/CopyAnswer";
import { LearningHint } from "@/components/learning/LearningHint";
import { ExpertOnly } from "@/components/experience/ExpertOnly";
import {
  PivotAndScores,
  type PivotMoment,
  type SalesMoment,
  type SalesIntel,
} from "@/components/sales-coach/PivotAndScores";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import {
  BUSY_RUN_NONE,
  BUSY_RUN_UNREAD,
  busyRunSentence,
  comesBackSentence,
  holdForHolder,
  lostRunEndsAt,
  lostVerdict,
  markLost,
  stableKey,
  startLostRun,
  stoppedRunLine,
  type LostRead,
  type LostRun,
} from "@/lib/http/lostAnswer";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { namingSignedOut } from "@/lib/http/signedOut";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * SessionCoachTools — C.A.R.E features applied to a Live Sales Coach
 * session (founder spec): Summarize, Ask coach, Dissect. Each reuses the
 * existing engine (§A21/§A13):
 *   - summarize  → /api/coach/sales-session/[id]/summarize
 *   - ask coach  → /api/coach/sales-session/[id]/ask-coach
 *   - dissect    → /api/coach/sales-session/dissect
 *
 * Spawn task + Decision dialogue were removed from this surface (founder
 * 2026-07-03). Their engines/routes are untouched — only the entry points
 * here are gone, so nothing else that calls those routes breaks (§1.5).
 */

type Tool = "summarize" | "ask" | "dissect" | null;
type DissectView = {
  hasSignal: boolean;
  strengths: { point: string; example: string; why: string }[];
  growthAreas: { opportunity: string; nextStep: string; why: string }[];
  standoutStrategy: { name: string; example: string; why: string } | null;
  overall?: string;
  /** WHICH empty this was (3828776b). Absent on a read stored before 2026-09-10. */
  emptyShape?: string;
};

/** The shapes that mean the COACH failed, not the call. Mirrors the app's `capture-issue.ts`. */
const COACH_FAILED = new Set(["llm_empty", "unparsable", "threw"]);

/**
 * What to say when a dissect comes back with nothing.
 *
 * THIS USED TO SAY "Not enough of your side of the conversation to teach from yet." — the exact sentence
 * this project already withdrew from the mobile app, because it is FALSE for most of these calls and it
 * reads as a judgement of the rep. Measured on production 2026-09-10: the sessions whose dissect comes
 * back empty are the LONGER ones — median 691 transcript words against 357 for the ones that succeed.
 * Thin content would be SHORT. Telling somebody their 691-word conversation was not enough of a
 * conversation is both wrong and discouraging, and it was still being said here.
 *
 * The coach now records which empty it hit, and the POST returns it, so this can say the true thing.
 */
export function emptyDissectMessage(shape: string | undefined): string {
  if (shape === "provider_unavailable") {
    return "The AI coach is unavailable right now, so nothing was written. Your recording is saved. Try again in a few minutes.";
  }
  if (shape && COACH_FAILED.has(shape)) {
    return "The coach started reading this call and stopped before it produced anything. The recording is fine — this is the write-up failing, and running it again usually works.";
  }
  if (shape === "no_agent_turns") {
    return "Your side of this call was not captured, so there is nothing to teach from. Re-labelling the speakers can recover it.";
  }
  if (shape === "no_strengths") {
    return "The coach read this call through and did not find a moment it could teach from. That is about this conversation, not about you.";
  }
  // No shape: an older read, or a shape we do not recognise. Say what is certainly true and nothing more.
  return "The coach ran and produced nothing for this call. Running it again often works.";
}

export function SessionCoachTools({
  sessionId,
  onSeek,
}: {
  sessionId: string;
  /** RSS Phase 6: plays the call from a cited moment (the page's player). Absent → citations link instead. */
  onSeek?: (seconds: number) => void;
}) {
  const [tool, setTool] = useState<Tool>(null);

  return (
    <section className="rounded-xl border border-default bg-surface-raised p-4">
      <h2 className="text-sm font-semibold text-primary mb-3">Coach tools</h2>
      <div className="flex flex-wrap gap-2">
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Summarize"
          whatItIs="Generates a concise recap of this session — what happened, start to finish."
          why="After a call, the details blur fast. A summary gives you the shape of the conversation to reflect on before you dissect the specifics."
          how="Open it, then run the summary. Re-run any time the transcript changes."
          principle="You can't learn from a call you can't remember."
        >
        <ToolButton
          icon={FileText}
          label="Summarize"
          active={tool === "summarize"}
          onClick={() => setTool(tool === "summarize" ? null : "summarize")}
        />
        </LearningHint>
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Ask coach"
          whatItIs="Opens a box to ask the coach a specific question about this call and get an answer grounded in what was said."
          why="General advice is cheap; advice about your actual conversation is where growth happens. This is where you interrogate the moments that mattered."
          how="Ask something concrete — 'How could I have handled the price objection?' — and read the reasoning, not just the verdict."
          principle="The sharpest lessons come from your own real moments, questioned honestly."
        >
        <ToolButton
          icon={MessageCircleQuestion}
          label="Ask coach"
          active={tool === "ask"}
          onClick={() => setTool(tool === "ask" ? null : "ask")}
        />
        </LearningHint>
        <LearningHint
          as="inline-block"
          category="Sales Coach · Coach tools"
          title="Dissect"
          whatItIs="Runs a deep, full-conversation teaching evaluation — strengths, growth areas, and your standout strategy."
          why="A summary tells you what happened; a dissect tells you what to repeat and what to change. It's the heaviest analysis, reasoned from your coaching methodology."
          how="Run it once the call has enough of your side to teach from. It reads back the last one for free, so you can revisit without re-spending."
          principle="Growth compounds when you name what worked, not just what went wrong."
        >
        <ToolButton
          icon={Microscope}
          label="Dissect"
          active={tool === "dissect"}
          onClick={() => setTool(tool === "dissect" ? null : "dissect")}
        />
        </LearningHint>
      </div>

      {tool === "summarize" && <SummarizePanel sessionId={sessionId} />}
      {tool === "ask" && <AskCoachPanel sessionId={sessionId} onSeek={onSeek} />}
      {tool === "dissect" && <DissectPanel sessionId={sessionId} />}
    </section>
  );
}

function ToolButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: typeof FileText;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border transition-colors ${
        active
          ? "border-ember-400/50 bg-ember-400/10 text-brand"
          : "border-default text-secondary hover:text-primary"
      }`}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden />
      {label}
    </button>
  );
}

function PanelBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3 rounded-lg border border-default bg-base/40 p-3">
      {children}
    </div>
  );
}

/**
 * Dissect — a deep, full-conversation teaching evaluation. Reads back the
 * last one on open (no LLM cost), runs/re-runs on demand. Standout strategy
 * is shown FIRST as the thing to repeat; strengths before growth (tone law,
 * §A18 — not a scorecard).
 */
const DISSECT_LOST_NONE = "The server did not answer, and no new dissect was saved. Run it again when you are ready.";
const DISSECT_LOST_UNREAD =
  "The server did not answer, so the dissect may have been run. Use Try again to read it before running another, so it is not run twice.";
const DISSECT_LOST_RUNNING =
  "The server has not answered yet, so the dissect may still be running. Use Check again in a minute to read it before running another, so it is not run twice.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const DISSECT_STOPPED = stoppedRunLine("The dissect", "it can't be run again");
/** The dissect route's maxDuration (src/app/api/coach/sales-session/dissect/route.ts). */
const DISSECT_MAX_S = 60;
/**
 * A run the platform stopped (504/408) keeps its claim until it goes stale (review round 48). The dissect, summarize and
 * ask-coach routes clear a stale claim by their holder's window (withAiRunClaim's holderMaxSeconds), so the hold lasts
 * claimStaleMs of that window from the press. Any other loss keeps the press's own window.
 */
/**
 * A stopped dissect or summary is kept in this tab per call (review round 49), so a reload inside its hold keeps the
 * button off and says when it comes back. Only a stopped run is kept: it stored nothing, so what is stored when the page
 * loads again is what a new copy is told apart from. A run that may still be going is not kept: its copy shows when it
 * lands, and a press meanwhile gets the route's true "still being worked on".
 */
export const DISSECT_HOLD_SCOPE = "session-dissect";
export const SUMMARY_HOLD_SCOPE = "session-summary";
/**
 * A stopped Ask Coach question is kept the same way, per call and question (review round 49). A reload forgets which
 * questions were held, so asking a kept question again reads the saved chats instead of paying, and shows the held line.
 */
export const ASK_HOLD_SCOPE = "session-ask";

function markLostHeld(run: LostRun, status: number | null, holderMaxS: number): LostRun {
  const lost = markLost(run, status);
  return lost.timedOut ? holdForHolder(lost, holderMaxS) : lost;
}
/** What a dissect says, as one key: a copy shown from the run's answer and the same copy read back compare equal. */
function dissectKey(d: DissectView | null | undefined): string {
  if (!d?.hasSignal) return "none";
  return stableKey({ strengths: d.strengths ?? [], growthAreas: d.growthAreas ?? [], standoutStrategy: d.standoutStrategy ?? null, overall: d.overall ?? null });
}

function DissectPanel({ sessionId }: { sessionId: string }) {
  const [loading, setLoading] = useState(false);
  // Re-entrancy latch: run() POSTs a dissect, which server-side does a RAW append-only events.insert
  // (runAndStoreDissect → events; no dedup). `loading` state + a disabled button both need a re-render, so
  // two fast clicks would store TWO dissect events for one session — unrecoverable append-only rows.
  // (NOTE, verified in salesElo.getAgentEloGames: ELO dedups by session and takes the LATEST dissect, so a
  // duplicate does NOT skew the rating — the harm is pollution of the immutable event log, not ELO. Still
  // worth preventing: duplicate immutable rows are wrong and any per-event analysis must then dedup.) A ref
  // updates synchronously so the second click short-circuits. See reference_append_only_double_write_react_flag_guard.
  const runningRef = useRef(false);
  const [dissect, setDissect] = useState<DissectView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  // A run whose answer was lost may still have stored a dissect: the stored one known before the press, so the
  // read-back can tell a new one from the old (a run that found nothing stores nothing, so it is the stored one that
  // counts, not the screen), and whether the run may still be going or the read-back failed (sweep 2026-12-25). While
  // held, Run waits for a read that settles it, so a lost answer never turns into a second paid run.
  const storedKeyRef = useRef<string>(dissectKey(null));
  const lostBeforeRef = useRef<string>(dissectKey(null));
  const lostRunRef = useRef<LostRun | null>(null);
  const [lostHold, setLostHold] = useState<null | "failed" | "running">(null);
  // The platform stopped this press's run (504/408): the held line says so rather than "may still be running" (review
  // round 48), and when it comes back: this is the hold's end, or false (review round 49).
  const [lostTimedOut, setLostTimedOut] = useState<number | false>(false);
  // Another press's run is still going (review round 43): the route's sentence, held behind a read-only Check again in
  // place of the lost-answer lines, since this press paid for nothing. Null when the hold is a lost answer.
  const busyRef = useRef<string | null>(null);
  const [busyLine, setBusyLine] = useState<string | null>(null);

  // A failed read of a saved dissect is said (2026-11-23), not shown as "run a dissect". Try again reads the stored
  // one again, at no cost (2026-12-24 sweep: the line said to refresh). Only the newest read lands, and running a
  // dissect drops a read still on its way, so an older stored one can't replace the fresh run.
  const latestRead = useLatestOnly();
  const readSaved = useCallback(async () => {
    const isLatest = latestRead();
    try {
      const r = await fetch(`/api/coach/sales-session/dissect?sessionId=${sessionId}`);
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (!isLatest()) return SUPERSEDED;
      storedKeyRef.current = dissectKey(d?.dissect ?? null);
      if (d?.dissect) setDissect(d.dissect as DissectView);
      setReadFailed(false);
      // unsaved-result: none (the dissect, the summary and Ask Coach answers are stored on the call and read back on load; an Ask answer whose save failed is marked)
      const kept = lostRunRef.current ? null : readHold(DISSECT_HOLD_SCOPE, sessionId);
      if (kept?.stopped) {
        lostBeforeRef.current = storedKeyRef.current;
        lostRunRef.current = runOfHold(kept);
        setLostTimedOut(kept.endsAt);
        setLostHold("running");
      }
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setReadFailed(true);
    } finally {
      if (isLatest()) setLoaded(true);
    }
  }, [sessionId, latestRead]);
  useEffect(() => {
    void readSaved();
  }, [readSaved]);

  // After a run whose answer was lost: read the stored dissect. "new" = one that differs from the dissect stored before
  // the press is stored, so it is shown; "none" = the read worked and shows nothing new.
  const readLost = useCallback(async (): Promise<LostRead> => {
    latestRead();
    try {
      const r = await fetch(`/api/coach/sales-session/dissect?sessionId=${sessionId}`);
      if (!r.ok) return "failed";
      const d = (await r.json()) as { dissect?: DissectView | null };
      const got = d?.dissect ?? null;
      const key = dissectKey(got);
      if (got && key !== "none" && key !== lostBeforeRef.current) {
        storedKeyRef.current = key;
        setDissect(got);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  }, [sessionId, latestRead]);
  const settleLost = useCallback((seen: LostRead) => {
    const v = lostVerdict(seen, lostRunRef.current);
    setLostHold(v === "failed" || v === "running" ? v : null);
    setReadFailed(false);
    setError(v === "none" ? (busyRef.current ? BUSY_RUN_NONE : DISSECT_LOST_NONE) : null);
    if (v === "new" || v === "none") {
      busyRef.current = null;
      setBusyLine(null);
      keepRun(DISSECT_HOLD_SCOPE, sessionId, null);
    }
  }, [sessionId]);
  const lose = useCallback(async (status: number | null) => {
    busyRef.current = null;
    setBusyLine(null);
    if (lostRunRef.current) lostRunRef.current = markLostHeld(lostRunRef.current, status, SESSION_RUN_HOLDER_MAX_S);
    const stopped = lostRunRef.current?.timedOut ? lostRunRef.current : null;
    setLostTimedOut(stopped ? lostRunEndsAt(stopped) : false);
    keepRun(DISSECT_HOLD_SCOPE, sessionId, stopped);
    settleLost(await readLost());
  }, [sessionId, readLost, settleLost]);
  // The held line's Try again / Check again: a read only, never a run. Still failing keeps the line, which then says so.
  const checkLost = useCallback(async () => {
    const seen = await readLost();
    settleLost(seen);
  }, [readLost, settleLost]);

  const run = async () => {
    if (runningRef.current || lostHold) return;
    runningRef.current = true;
    latestRead();
    setLoading(true);
    setError(null);
    lostBeforeRef.current = storedKeyRef.current;
    lostRunRef.current = startLostRun(DISSECT_MAX_S);
    setLostTimedOut(false);
    try {
      let res: Response;
      let d: { dissect?: DissectView | null; error?: string } | null;
      try {
        res = await fetch("/api/coach/sales-session/dissect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
        d = await res.json().catch(() => null);
      } catch {
        // No answer at all: the dissect may have been run and stored, or may still be running. Read it before offering
        // another paid run.
        await lose(null);
        return;
      }
      if (!res.ok) {
        if (answerMayHaveLanded(res.status, d)) {
          await lose(res.status);
          return;
        }
        // A run already going for this call (review round 43): nothing was paid for, and pressing again would pay once
        // that run had stored its dissect. Its sentence, and a Check again that only reads.
        const busy = busyRunSentence(res.status, d);
        if (busy) {
          // The run holding the claim may be the server's own post-call run, so the hold lasts its window, not this
          // route's minute (review round 46).
          if (lostRunRef.current) lostRunRef.current = holdForHolder(lostRunRef.current, SESSION_RUN_HOLDER_MAX_S);
          busyRef.current = busy;
          setBusyLine(busy);
          setLostHold("running");
          return;
        }
        const b = namingSignedOut(res.status, d);
        setError(b?.error ?? "The dissect couldn't be run. Try again in a moment.");
        return;
      }
      if (!d || typeof d !== "object" || !("dissect" in d)) {
        // A 2xx whose body was cut off: the dissect was run, so read it rather than run it again.
        await lose(res.status);
        return;
      }
      setDissect(d.dissect ?? null);
      if (d.dissect?.hasSignal) storedKeyRef.current = dissectKey(d.dissect);
      if (!d.dissect?.hasSignal) {
        setError(emptyDissectMessage(d.dissect?.emptyShape));
      }
    } finally {
      setLoading(false);
      runningRef.current = false;
    }
  };

  const hasContent = dissect?.hasSignal;

  return (
    <PanelBox>
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs text-secondary">
          A deep, full-conversation evaluation — what you did well, where to
          grow, and your standout strategy.
        </p>
        <LoadingButton
          pending={loading}
          disabled={lostHold !== null}
          onClick={() => void run()}
          icon={<Microscope className="w-3.5 h-3.5" aria-hidden />}
          className="inline-flex items-center gap-1.5 shrink-0 bg-ember-400 hover:bg-ember-500 disabled:opacity-50 text-[#09090B] text-xs font-semibold px-3 py-1.5 rounded-lg"
        >
          {hasContent ? "Re-run" : "Dissect"}
        </LoadingButton>
      </div>

      {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
      {lostHold === "failed" && !loading && (
        <LoadFailedLine onRetry={checkLost} className="text-xs text-amber-300">{busyLine ? BUSY_RUN_UNREAD : DISSECT_LOST_UNREAD}</LoadFailedLine>
      )}
      {lostHold === "running" && !loading && (
        <StillRunningLine onCheck={checkLost} className="text-xs text-amber-300">{busyLine ?? (lostTimedOut ? `${DISSECT_STOPPED} ${comesBackSentence(lostTimedOut)}` : DISSECT_LOST_RUNNING)}</StillRunningLine>
      )}

      {readFailed && !hasContent && !loading && !error && (
        <LoadFailedLine onRetry={readSaved} className="text-[11px] text-muted">Couldn&apos;t load this call&apos;s saved dissect. You can also run it again.</LoadFailedLine>
      )}
      {!hasContent && loaded && !readFailed && !loading && !error && !lostHold && (
        <p className="text-[11px] text-muted">
          Run a dissect once the conversation has enough of your side to teach
          from. It reasons from your coaching methodology.
        </p>
      )}

      {hasContent && (
        <div className="space-y-4 mt-1">
          {dissect.standoutStrategy && (
            <div className="rounded-lg border border-ember-400/40 bg-ember-400/[0.06] p-3">
              <p className="text-[10px] uppercase tracking-widest text-brand font-bold mb-1">
                Your standout strategy
              </p>
              <p className="text-sm font-semibold text-primary">
                {dissect.standoutStrategy.name}
              </p>
              <ExpertOnly>
                {dissect.standoutStrategy.example && (
                  <p className="text-xs text-secondary italic mt-1">
                    &ldquo;{dissect.standoutStrategy.example}&rdquo;
                  </p>
                )}
                {dissect.standoutStrategy.why && (
                  <p className="text-xs text-secondary mt-1">
                    {dissect.standoutStrategy.why}
                  </p>
                )}
              </ExpertOnly>
            </div>
          )}

          {dissect.strengths.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold mb-2">
                What you did well
              </p>
              <div className="space-y-2.5">
                {dissect.strengths.map((s, i) => (
                  <div key={i} className="text-xs">
                    <p className="text-primary font-medium">{s.point}</p>
                    {/* Standard (0110): the point is the takeaway; the quote +
                        reasoning are the "explanation" the founder asked to
                        simplify away. Expert sees them; Standard sees just the
                        point. Switch to Expert for the full dissect. */}
                    <ExpertOnly>
                      {s.example && (
                        <p className="text-muted italic mt-0.5">
                          &ldquo;{s.example}&rdquo;
                        </p>
                      )}
                      {s.why && (
                        <p className="text-secondary mt-0.5">{s.why}</p>
                      )}
                    </ExpertOnly>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dissect.growthAreas.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-amber-300 font-bold mb-2">
                Opportunities to grow
              </p>
              <div className="space-y-2.5">
                {dissect.growthAreas.map((g, i) => (
                  <div key={i} className="text-xs">
                    <p className="text-primary font-medium">{g.opportunity}</p>
                    {g.nextStep && (
                      <p className="text-secondary mt-0.5">
                        <span className="text-brand">Try next:</span> {g.nextStep}
                      </p>
                    )}
                    <ExpertOnly>
                      {g.why && <p className="text-muted mt-0.5">{g.why}</p>}
                    </ExpertOnly>
                  </div>
                ))}
              </div>
            </div>
          )}

          {dissect.overall && (
            <p className="text-xs text-secondary leading-relaxed border-t border-default pt-3">
              {dissect.overall}
            </p>
          )}
        </div>
      )}
    </PanelBox>
  );
}

const ASK_LOST_NONE = "The coach did not answer, and nothing was saved. Your question is still in the box: ask it again when you are ready.";
const ASK_LOST_NONE_ELSEWHERE = "The coach did not answer, and nothing was saved. Ask it again when you are ready.";
const ASK_FOUND_UNCLEAR =
  "A saved answer to this question is shown below, but it may be from an earlier chat, because your saved questions had not loaded when you asked. Your question is still in the box.";
const SUMMARY_LOST_NONE = "The server did not answer, and no new summary was saved. Try again when you are ready.";
const SUMMARY_LOST_UNREAD =
  "The server did not answer, so the summary may have been written. Use Try again to read it before summarizing again, so it is not written twice.";
const SUMMARY_LOST_RUNNING =
  "The server has not answered yet, so the summary may still be being written. Use Check again in a minute to read it before summarizing again, so it is not written twice.";
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const SUMMARY_STOPPED = stoppedRunLine("The summary", "Re-summarize stays off");
/** The summarize route's maxDuration (src/app/api/coach/sales-session/[id]/summarize/route.ts). */
const SUMMARY_MAX_S = 60;
/** The ask-coach route's maxDuration (src/app/api/coach/sales-session/[id]/ask-coach/route.ts). */
const ASK_MAX_S = 60;
/**
 * The cross-call Ask's maxDuration (src/app/api/coach/remote/ask/route.ts). It holds the same key (the ask-coach route's
 * holderMaxSeconds), so a busy answer may come from a run that goes on this long (sweep 2026-12-26).
 */
const ASK_HOLDER_MAX_S = 120;
/** The platform stopped the coach's run for a question (504/408): held until the server lets go of it (review round 48). */
export function askStoppedLine(q: string): string {
  return stoppedRunLine(`The coach's answer to “${q}”`, "that question can't be asked again");
}
function hasStoredSummary(d: Record<string, unknown>): boolean {
  return Boolean(d.summary || (Array.isArray(d.moments) && d.moments.length) || d.pivot || d.intel);
}
// Key-sorted (review round 41): the stored moments, pivot and intel come back from jsonb with their keys reordered.
function summaryKey(d: Record<string, unknown>): string {
  return stableKey([d.summary ?? null, Array.isArray(d.moments) ? d.moments : [], d.pivot ?? null, d.intel ?? null]);
}

function SummarizePanel({ sessionId }: { sessionId: string }) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<string | null>(null);
  const [pivot, setPivot] = useState<PivotMoment | null>(null);
  const [moments, setMoments] = useState<SalesMoment[]>([]);
  const [intel, setIntel] = useState<SalesIntel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What the panel shows, as one key, so a read-back after a lost answer can tell a new summary from the one already on
  // screen (sweep 2026-12-25).
  const shownRef = useRef<string>(summaryKey({}));
  const lostBeforeRef = useRef<string>(summaryKey({}));
  const lostRunRef = useRef<LostRun | null>(null);
  const [lostHold, setLostHold] = useState<null | "failed" | "running">(null);
  // The platform stopped this press's run (504/408): the held line says so (review round 48), and when it comes back:
  // this is the hold's end, or false (review round 49).
  const [lostTimedOut, setLostTimedOut] = useState<number | false>(false);
  // Another press's run is still going (review round 43): its sentence, held behind a read-only Check again.
  const busyRef = useRef<string | null>(null);
  const [busyLine, setBusyLine] = useState<string | null>(null);
  const apply = useCallback((d: Record<string, unknown>) => {
    shownRef.current = summaryKey(d);
    setSummary((d.summary as string | null) ?? null);
    setPivot((d.pivot as PivotMoment | null) ?? null);
    setMoments(Array.isArray(d.moments) ? (d.moments as SalesMoment[]) : []);
    setIntel((d.intel as SalesIntel | null) ?? null);
    setLoaded(true);
  }, []);

  // Generate (POST) — the LLM run. Used when nothing is stored yet AND for the
  // explicit "Re-summarize".
  // After a run whose answer was lost: read the stored summary (no AI cost). "new" = it differs from what was on screen
  // before the press, so it is shown; "none" = the read worked and shows nothing new.
  const readLost = useCallback(async (): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/summarize`);
      if (!r.ok) return "failed";
      const d = (await r.json()) as Record<string, unknown>;
      if (hasStoredSummary(d) && summaryKey(d) !== lostBeforeRef.current) {
        apply(d);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  }, [sessionId, apply]);
  const settleLost = useCallback((seen: LostRead) => {
    const v = lostVerdict(seen, lostRunRef.current);
    setLostHold(v === "failed" || v === "running" ? v : null);
    setError(v === "none" ? (busyRef.current ? BUSY_RUN_NONE : SUMMARY_LOST_NONE) : null);
    if (v === "new" || v === "none") {
      busyRef.current = null;
      setBusyLine(null);
      keepRun(SUMMARY_HOLD_SCOPE, sessionId, null);
    }
  }, [sessionId]);
  const lose = useCallback(async (status: number | null) => {
    busyRef.current = null;
    setBusyLine(null);
    if (lostRunRef.current) lostRunRef.current = markLostHeld(lostRunRef.current, status, SESSION_RUN_HOLDER_MAX_S);
    const stopped = lostRunRef.current?.timedOut ? lostRunRef.current : null;
    setLostTimedOut(stopped ? lostRunEndsAt(stopped) : false);
    keepRun(SUMMARY_HOLD_SCOPE, sessionId, stopped);
    settleLost(await readLost());
  }, [sessionId, readLost, settleLost]);
  // The held line's Try again reads, it never summarizes. Still failing keeps the line, which then says so.
  const checkLost = useCallback(async () => {
    settleLost(await readLost());
  }, [readLost, settleLost]);

  // Generate (POST) — the LLM run. Used when nothing is stored yet AND for the
  // explicit "Re-summarize".
  const generate = useCallback(async () => {
    setLoading(true);
    setError(null);
    lostBeforeRef.current = shownRef.current;
    lostRunRef.current = startLostRun(SUMMARY_MAX_S);
    setLostTimedOut(false);
    try {
      let res: Response;
      let d: Record<string, unknown> | null;
      try {
        res = await fetch(`/api/coach/sales-session/${sessionId}/summarize`, {
          method: "POST",
        });
        d = await res.json().catch(() => null);
      } catch {
        // No answer: the summary may have been written and stored, or may still be being written. Read it before
        // offering another paid run.
        await lose(null);
        return;
      }
      if (!res.ok) {
        if (answerMayHaveLanded(res.status, d)) {
          await lose(res.status);
          return;
        }
        // A run already going for this call (review round 43): its sentence, and a Check again that only reads, since a
        // second press would pay again once that run had stored its summary.
        const busy = busyRunSentence(res.status, d);
        if (busy) {
          // The server's own post-call run may hold this claim: hold for its window (review round 46).
          if (lostRunRef.current) lostRunRef.current = holdForHolder(lostRunRef.current, SESSION_RUN_HOLDER_MAX_S);
          busyRef.current = busy;
          setBusyLine(busy);
          setLostHold("running");
          return;
        }
        const b = namingSignedOut(res.status, d) as { error?: string } | null;
        setError(b?.error ?? "The summary couldn't be written. Try again in a moment.");
        return;
      }
      if (!d) {
        // A 2xx whose body was cut off: the summary was written, so read it rather than write it again.
        await lose(res.status);
        return;
      }
      apply(d);
    } finally {
      setLoading(false);
    }
  }, [sessionId, apply, lose]);

  // Founder 2026-07-07 (§1.5.1 / AMD-006 L3 — remove the unnecessary intermediate
  // step): opening the Summarize tab ACTIVATES the feature. Read back an existing
  // summary first (cheap GET, no LLM); only generate (POST) if none exists yet.
  // No separate "Summarize this session" button.
  // A failed read is not "nothing stored" (review 2026-12-15): it used to fall through to generate(), a paid run over
  // a summary that may exist. It now says so; Try again re-reads, it does not generate.
  const [readFailed, setReadFailed] = useState(false);
  const [readNonce, setReadNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          `/api/coach/sales-session/${sessionId}/summarize`
        );
        if (cancelled) return;
        if (!res.ok) {
          setReadFailed(true);
          setLoading(false);
          return;
        }
        setReadFailed(false);
        const d = await res.json();
        if (cancelled) return;
        // A stopped run kept from before a reload (review round 49): held again, and never summarized on opening, since
        // the server still holds that run's claim.
        const kept = lostRunRef.current ? null : readHold(SUMMARY_HOLD_SCOPE, sessionId);
        if (kept?.stopped) {
          if (hasStoredSummary(d)) apply(d);
          lostBeforeRef.current = hasStoredSummary(d) ? summaryKey(d) : summaryKey({});
          lostRunRef.current = runOfHold(kept);
          setLostTimedOut(kept.endsAt);
          setLostHold("running");
          setLoading(false);
          return;
        }
        if (hasStoredSummary(d)) {
          apply(d);
          setLoading(false);
          return;
        }
        if (!cancelled) await generate();
      } catch {
        if (!cancelled) {
          setReadFailed(true);
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, apply, generate, readNonce]);

  return (
    <PanelBox>
      {loading && !loaded && (
        <p className="inline-flex items-center gap-1.5 text-xs text-tertiary">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Summarizing this
          session…
        </p>
      )}
      {readFailed && (
        <p role="alert" className="text-xs text-amber-300">
          Couldn&apos;t load the summary.{" "}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReadNonce((n) => n + 1);
            }}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-amber-300">
          {error}{" "}
          <button
            type="button"
            onClick={() => void generate()}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {lostHold === "failed" && !loading && (
        <LoadFailedLine onRetry={checkLost} className="text-xs text-amber-300">{busyLine ? BUSY_RUN_UNREAD : SUMMARY_LOST_UNREAD}</LoadFailedLine>
      )}
      {lostHold === "running" && !loading && (
        <StillRunningLine onCheck={checkLost} className="text-xs text-amber-300">{busyLine ?? (lostTimedOut ? `${SUMMARY_STOPPED} ${comesBackSentence(lostTimedOut)}` : SUMMARY_LOST_RUNNING)}</StillRunningLine>
      )}
      {summary && (
        <p className="text-xs text-secondary leading-relaxed whitespace-pre-wrap">
          {plainBrief(summary)}
        </p>
      )}
      {/* A null summary after a completed run is ALWAYS a model failure/timeout here — the route 400s an empty
          transcript, so a reachable summary is never genuinely empty. Signal it (§3.4 honest-empty) instead of
          a blank panel with no error; the timeline/scores below still render if THEY succeeded (partial success). */}
      {loaded && !loading && !error && !lostHold && !summary && (
        <p className="text-xs text-amber-300">
          The summary couldn&apos;t be generated (the model may have timed out).{" "}
          <button
            type="button"
            onClick={() => void generate()}
            className="underline hover:no-underline"
          >
            Try again
          </button>
        </p>
      )}
      {/* Founder 2026-07-07: the Conversation Timeline + Pivot Moment + private
          scores at the END of the summary, via the shared component (§A13/§A21). */}
      {loaded && (
        <PivotAndScores
          sessionId={sessionId}
          pivot={pivot}
          moments={moments}
          intel={intel}
        />
      )}
      {loaded && (
        <LoadingButton
          pending={loading}
          disabled={lostHold !== null}
          onClick={() => void generate()}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-ember-400 disabled:opacity-60"
        >
          Re-summarize
        </LoadingButton>
      )}
    </PanelBox>
  );
}

/**
 * Ask Coach — multi-turn and saved (RSS Phase 6, Gong F13.8/F13.9). Each answer's [n] citations are time chips that
 * play the call from that line. Earlier chats on this call are listed and can be continued. Chats are the asker's own.
 */
// unsaved (review round 61): the route said its save failed, so this answer lives only on the screen and is marked.
type AskTurn = { role: "user" | "coach"; content: string; citations: Citation[]; unsaved?: boolean };
type SavedChat = { id: string; title: string; turns: AskTurn[] };
type LostAsk = {
  q: string;
  chatId: string | null;
  /** How many times each question-and-answer pair was already known before the press (on screen or saved). */
  known: Map<string, number>;
  /** The saved chats' ids before the press; null when that list had not loaded. */
  savedIds: Set<string> | null;
  run: LostRun;
  hold: "failed" | "running";
  /** The route's busy sentence (sweep 2026-12-25): another tab's run of this question holds the claim. */
  busy?: string | null;
};

/** Each question followed by the coach's answer, as one key per pair, counted. */
function pairCounts(turns: AskTurn[]): Map<string, number> {
  const out = new Map<string, number>();
  turns.forEach((t, i) => {
    const next = turns[i + 1];
    if (t.role !== "user" || next?.role !== "coach") return;
    const k = `${t.content.trim()}\u0000${next.content.trim()}`;
    out.set(k, (out.get(k) ?? 0) + 1);
  });
  return out;
}
/**
 * The pairs known before a press: the more of the screen's and the saved chat's count for each. Not a count of turns
 * (review round 41): an answer that showed but whose save failed leaves the screen ahead of the server.
 */
function knownPairs(screenTurns: AskTurn[], savedTurns: AskTurn[]): Map<string, number> {
  const a = pairCounts(screenTurns);
  for (const [k, n] of pairCounts(savedTurns)) a.set(k, Math.max(a.get(k) ?? 0, n));
  return a;
}
/** Whether a chat holds a new answer to the lost question: a pair for it seen more often than before the press. */
function hasNewAnswer(lost: LostAsk, chat: SavedChat): boolean {
  for (const [k, n] of pairCounts(chat.turns)) {
    if (k.slice(0, k.indexOf("\u0000")) === lost.q && n > (lost.known.get(k) ?? 0)) return true;
  }
  return false;
}
/**
 * Where the lost question's answer was saved, if it was. In the same chat for a follow-up; for a new question, in a chat
 * that was not saved before the press. When the saved chats had not loaded before the press, a chat that asked the
 * same question may be an older one: "unclear".
 */
function findAnswer(lost: LostAsk, chats: SavedChat[]): { chat: SavedChat; unclear: boolean } | null {
  if (lost.chatId) {
    const chat = chats.find((c) => c.id === lost.chatId && hasNewAnswer(lost, c));
    return chat ? { chat, unclear: false } : null;
  }
  const chat = chats.find((c) => !(lost.savedIds?.has(c.id) ?? false) && hasNewAnswer(lost, c));
  return chat ? { chat, unclear: lost.savedIds === null } : null;
}


function AskCoachPanel({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [saved, setSaved] = useState<SavedChat[]>([]);
  const [savedFailed, setSavedFailed] = useState(false);
  // Whether the saved-chats list has ever loaded (review round 41): a question asked before it did cannot tell its own
  // new chat from an older chat that asked the same thing.
  const savedLoadedRef = useRef(false);

  // Earlier questions that can't be loaded are said, not shown as none (2026-11-23), with Try again (2026-12-24). An
  // answer of "unavailable" is a failed read too, not "nothing saved" (review round 41).
  const latestSaved = useLatestOnly();
  const loadSaved = useCallback(async () => {
    const isLatest = latestSaved();
    try {
      const r = await fetch(`/api/coach/remote/ask?sessionId=${encodeURIComponent(sessionId)}`);
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; chats?: SavedChat[] } | null;
      if (!isLatest()) return SUPERSEDED;
      if (!j?.available) throw new Error("unavailable");
      setSaved(j.chats ?? []);
      savedRef.current = j.chats ?? [];
      savedLoadedRef.current = true;
      setSavedFailed(false);
    } catch {
      if (!isLatest()) return SUPERSEDED;
      setSavedFailed(true);
    }
  }, [sessionId, latestSaved]);
  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  // Questions whose answer was lost (sweep 2026-12-25, review round 41): each keeps its own hold until a read that works
  // settles it, so asking something else never forgets an earlier one. Each remembers what was asked, in which chat,
  // the question-and-answer pairs already known before the press (on screen and saved), and the saved chats then (null
  // when that list had not loaded), so a read of the saved chats can find the answer if the coach saved one.
  const [lost, setLost] = useState<LostAsk[]>([]);
  const lostRef = useRef<LostAsk[]>([]);
  const putLost = useCallback((next: LostAsk[]) => {
    lostRef.current = next;
    setLost(next);
  }, []);
  const savedRef = useRef<SavedChat[]>([]);
  const turnsRef = useRef<AskTurn[]>([]);
  const questionRef = useRef("");
  useEffect(() => {
    savedRef.current = saved;
    turnsRef.current = turns;
    questionRef.current = question;
  }, [saved, turns, question]);
  const askingRef = useRef(false);

  // One read of the saved chats: the list, or null when the read failed.
  const readChats = useCallback(async (): Promise<SavedChat[] | null> => {
    latestSaved();
    try {
      const r = await fetch(`/api/coach/remote/ask?sessionId=${encodeURIComponent(sessionId)}`);
      if (!r.ok) return null;
      const j = (await r.json()) as { available?: boolean; chats?: SavedChat[] } | null;
      if (!j?.available) return null;
      const chats = j.chats ?? [];
      setSaved(chats);
      savedRef.current = chats;
      savedLoadedRef.current = true;
      setSavedFailed(false);
      return chats;
    } catch {
      return null;
    }
  }, [sessionId, latestSaved]);

  // Settle one lost question with a read of the saved chats (null = the read failed).
  const settle = useCallback((q: string, chats: SavedChat[] | null) => {
    const entry = lostRef.current.find((l) => l.q === q);
    if (!entry) return;
    const found = chats ? findAnswer(entry, chats) : null;
    const read: LostRead = chats === null ? "failed" : found && !found.unclear ? "new" : "none";
    const v = lostVerdict(read, entry.run);
    if (found) {
      setChatId(found.chat.id);
      // An answer on screen that was saved nowhere is kept after the saved chat (cross-exam round 62): the saved copy
      // does not hold it, so replacing the thread would throw a paid answer away.
      setTurns((cur) => {
        const kept: AskTurn[] = [];
        cur.forEach((t, i) => {
          if (!t.unsaved) return;
          const asked = cur[i - 1];
          if (asked?.role === "user") kept.push(asked);
          kept.push(t);
        });
        return [...found.chat.turns, ...kept];
      });
    }
    if (found && !found.unclear) {
      // Only a box still holding the question asked is cleared.
      setQuestion((cur) => (cur.trim() === q ? "" : cur));
      setNotice(null);
    } else if (found) {
      setNotice(ASK_FOUND_UNCLEAR);
    }
    const rest = lostRef.current.filter((l) => l.q !== q);
    if (v === "failed" || v === "running") putLost([...rest, { ...entry, hold: v }]);
    else {
      putLost(rest);
      keepRun(ASK_HOLD_SCOPE, `${sessionId}:${q}`, null);
    }
    if (v === "none" && !found) setError(entry.busy ? BUSY_RUN_NONE : questionRef.current.trim() === q ? ASK_LOST_NONE : ASK_LOST_NONE_ELSEWHERE);
    else if (v !== "none") setError(null);
  }, [sessionId, putLost]);
  const checkLost = useCallback(async (q: string) => {
    settle(q, await readChats());
  }, [readChats, settle]);
  // Held only for a question still waiting on a read: a different one can be asked.
  const isHeld = (text: string) => lost.some((l) => l.q === text.trim());
  const askHeld = isHeld(question);

  const ask = async (override?: string) => {
    const q = (override ?? question).trim();
    if (q.length < 3) return;
    if (askingRef.current || lostRef.current.some((l) => l.q === q)) return;
    askingRef.current = true;
    setLoading(true);
    setError(null);
    setNotice(null);
    const sameChat = chatId ? savedRef.current.find((c) => c.id === chatId) : undefined;
    const entry: LostAsk = {
      q,
      chatId,
      known: knownPairs(turnsRef.current, sameChat?.turns ?? []),
      savedIds: savedLoadedRef.current ? new Set(savedRef.current.map((c) => c.id)) : null,
      run: startLostRun(ASK_MAX_S),
      hold: "failed",
    };
    type AskAnswer = { answer?: string | null; chatId?: string | null; citations?: Citation[]; suppressed?: boolean; error?: string; saved?: boolean };
    try {
      // A stopped run of this question kept from before a reload (review round 49): read the saved chats, never pay.
      const kept = readHold(ASK_HOLD_SCOPE, `${sessionId}:${q}`);
      if (kept?.stopped) {
        putLost([...lostRef.current.filter((l) => l.q !== q), { ...entry, run: runOfHold(kept), hold: "running" }]);
        settle(q, await readChats());
        return;
      }
      let res: Response | null = null;
      let body: AskAnswer | null = null;
      try {
        res = await fetch(`/api/coach/sales-session/${sessionId}/ask-coach`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: q, ...(chatId ? { chatId } : {}) }),
        });
        body = (await res.json().catch(() => null)) as AskAnswer | null;
      } catch {
        res = null;
      }
      // No answer, or one cut off: the coach may have answered and saved it, or may still be answering. The question
      // stays in the box and the saved chats are read, so a saved answer is shown instead of asked for twice (before,
      // this showed "HTTP 504" or a parser error).
      if (!res || (res.ok && !body) || (!res.ok && answerMayHaveLanded(res.status, body))) {
        // A 504/408 is held until the claim goes stale, by the cross-call Ask's window that shares the key (review round 48).
        const run = markLostHeld(entry.run, res?.status ?? null, ASK_HOLDER_MAX_S);
        if (run.timedOut) keepRun(ASK_HOLD_SCOPE, `${sessionId}:${q}`, run);
        putLost([...lostRef.current.filter((l) => l.q !== q), { ...entry, run }]);
        settle(q, await readChats());
        return;
      }
      // Another tab is still answering this question (sweep 2026-12-25): nothing was paid for, and its answer will be
      // saved. The route's sentence and a Check again that reads the saved chats, never a second paid press.
      const busy = busyRunSentence(res.status, body);
      if (busy) {
        putLost([...lostRef.current.filter((l) => l.q !== q), { ...entry, run: holdForHolder(entry.run, ASK_HOLDER_MAX_S), busy }]);
        settle(q, await readChats());
        return;
      }
      const d = (namingSignedOut(res.status, body) ?? {}) as AskAnswer;
      if (!res.ok) {
        setError(d.error ?? "The coach couldn't answer that. Try again in a moment.");
        return;
      }
      setTurns((t) => [
        ...t,
        { role: "user", content: q, citations: [] },
        { role: "coach", content: d.answer ?? "The coach isn't answering on this account right now.", citations: d.citations ?? [], ...(d.answer && (d.saved === false || (d.saved !== true && !d.chatId)) ? { unsaved: true } : {}) },
      ]);
      if (d.chatId) setChatId(d.chatId);
      // Only a box still holding the question asked is cleared: a follow-up typed while the coach answered stays.
      setQuestion((cur) => (cur.trim() === q ? "" : cur));
    } finally {
      askingRef.current = false;
      setLoading(false);
    }
  };

  const thread = (
    <div className="mt-2 space-y-2">
      <UnsavedResult shown={turns.some((t) => t.unsaved)} />
      {turns.map((t, i) =>
        t.role === "user" ? (
          <p key={i} className="text-xs font-semibold text-primary">You: {t.content}</p>
        ) : (
          <div key={i}>
            <CitedAnswer text={t.content} citations={t.citations} onSeek={onSeek} />
            <CopyAnswer text={citedPlainText(t.content, t.citations)} />
          </div>
        )
      )}
    </div>
  );

  return (
    <PanelBox>
      <LearningHint
        as="block"
        category="Sales Coach · Coach tools"
        title="Your question to the coach"
        whatItIs="The box where you type what you want to understand about this specific call."
        why="The quality of the answer follows the quality of the question. A vague ask gets a vague lesson; a pointed one — a named objection, a specific stall — gets something you can actually use next time."
        how="Write one concrete question about a real moment in the call. The coach answers from the transcript, not from generic sales advice."
        principle="Ask about the moment that stung — that's where the learning is."
      >
      <textarea aria-label={chatId ? "Ask a follow-up…" : "Ask the coach about this call — e.g. 'How could I have handled the price objection?'"}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder={chatId ? "Ask a follow-up…" : "Ask the coach about this call — e.g. 'How could I have handled the price objection?'"}
        rows={2}
        className="w-full text-xs bg-base border border-default rounded-lg px-3 py-2 text-primary placeholder:text-muted focus:outline-none focus:border-strong resize-none"
      />
      </LearningHint>
      <LoadingButton
        pending={loading}
        onClick={() => void ask()}
        disabled={question.trim().length < 3 || askHeld}
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-ember-400 disabled:opacity-50"
      >
        Ask
      </LoadingButton>
      {/* C-CI-27: quick-start chips — one click asks it, as on a deal's Ask; the rest are in the library below. A chip
          fills only an empty box, so typed words stay, and a chip whose question is waiting on a read is held. */}
      {turns.length === 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CALL_QUICK_START.map((p) => (
            <button key={p.id} type="button" title={p.text} disabled={loading || isHeld(p.text)}
              onClick={() => { setQuestion((cur) => (cur.trim() ? cur : p.text)); void ask(p.text); }}
              className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
              {p.title}
            </button>
          ))}
        </div>
      )}
      {/* A picked prompt goes after what is already typed, never over it (sweep 2026-12-25). */}
      {!loading && turns.length === 0 && <PromptLibrary scope="call" onPick={(text) => setQuestion((cur) => (cur.trim() ? `${cur.trimEnd()}\n${text}` : text))} />}
      {error && <p role="alert" className="text-xs text-amber-300 mt-2">{error}</p>}
      {notice && <p role="status" className="text-xs text-amber-300 mt-2">{notice}</p>}
      {!loading && lost.map((l) =>
        l.hold === "running" ? (
          <StillRunningLine key={l.q} onCheck={() => checkLost(l.q)} className="text-xs text-amber-300 mt-2">
            {l.busy ?? (l.run.timedOut ? `${askStoppedLine(l.q)} ${comesBackSentence(lostRunEndsAt(l.run))}` : `The coach has not answered “${l.q}” yet, so the answer may still be on its way. Use Check again in a minute to look before asking again, so it is not asked twice.`)}
          </StillRunningLine>
        ) : (
          <LoadFailedLine key={l.q} onRetry={() => checkLost(l.q)} className="text-xs text-amber-300 mt-2">
            {l.busy ? BUSY_RUN_UNREAD : `The coach did not answer “${l.q}”, so the answer may have been saved, and your questions on this call could not be read. Use Try again to look before asking again, so it is not asked twice.`}
          </LoadFailedLine>
        )
      )}
      {thread}
      {chatId && (
        <button type="button" onClick={() => { setChatId(null); setTurns([]); }} className="mt-2 text-[11px] text-muted hover:text-primary">
          Start a new question
        </button>
      )}
      {savedFailed && turns.length === 0 && (
        <LoadFailedLine onRetry={loadSaved} className="text-[11px] text-muted">Couldn&apos;t load your earlier questions on this call.</LoadFailedLine>
      )}
      {saved.length > 0 && turns.length === 0 && (
        <div className="mt-3 border-t border-default pt-2">
          <p className="text-[11px] text-muted mb-1">Your earlier questions on this call</p>
          {saved.map((c) => (
            <button key={c.id} type="button" onClick={() => { setChatId(c.id); setTurns(c.turns); }}
              className="block w-full truncate text-left text-xs text-brand hover:underline">
              {c.title}
            </button>
          ))}
        </div>
      )}
    </PanelBox>
  );
}
