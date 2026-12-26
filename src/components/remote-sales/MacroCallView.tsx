"use client";

import { CallContacts } from "./CallContacts";
import { isSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
import { CallPipelineLink } from "./CallPipelineLink";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, CheckCircle2, ClipboardCopy, Loader2, Mail, MessageSquareText, Sparkles } from "lucide-react";
import { callSkillScores } from "@/lib/coach/remote/yesterdayMetrics";
import { RemoteCallComments } from "@/components/remote-sales/RemoteCallComments";
import { downloadIcs } from "@/lib/coach/remote/ics";
import { errorText } from "@/lib/http/errorText";
import { answerMayHaveLanded, sendJson } from "@/lib/http/fetchJson";
import { Collapsible } from "@/components/ui/Collapsible";
import { BaseBySection } from "@/components/sales-coach/PitchDetail";
import type { StoredPitch } from "@/lib/coach/pitchScore/readPitchScore";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, comesBackSentence, holdForHolder, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { getJson, ServerSaid } from "@/lib/finance/getJson";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { briefWords, LONG_BRIEF_WORDS, plainBrief } from "@/lib/coach/v5/briefText";

/**
 * Remote Sales Macro Mode — one call, three tabs (docs/rss/MACRO-MODE-SPEC.md: "KEEP IT SIMPLE … 3 tabs").
 *
 *   Highlights   — Call Brief (the factual summary), Key Points, Next Steps; follow-up email / text drafts.
 *   Coaching     — the score out of 100, what they did well, what to improve (the growth review, whose tone law is
 *                  strengths first and growth as opportunity — the motivating wording the team asked for).
 *   Next Meeting — the agenda, what to bring up again, and the checklist the rep must review; each kept item becomes a
 *                  Task with its due date (reminders), and the prospect's next call date is set here.
 *
 * The rep's flow (the spec): Highlights → Coaching right after the call; Next Meeting a few days later, before the
 * second meeting. Every tab reads stored results; nothing is generated on open except where the rep asks.
 */
type BriefItem = { text: string; seq: number };
type Brief = {
  id: string;
  keyPoints: BriefItem[];
  nextSteps: BriefItem[];
  nextMeeting: { agenda: Array<{ text: string }>; bringUp: BriefItem[]; checklist: Array<{ text: string; due: string | null }> };
};
type BriefRes = {
  available?: boolean;
  reason?: string;
  brief: Brief | null;
  review: { kept: Array<{ text: string; due: string | null; task_id: string | null }>; createdAt: string } | null;
  prospect: { id: string; name: string | null; status: string; nextCallDate: string | null } | null;
  label: string | null;
  /** The viewer took this call. Only they link it to a pipeline and review its checklist (0304); a manager reads. */
  isOwner?: boolean;
};
type Tab = "highlights" | "coaching" | "next";
/**
 * Prepare it now after its answer was lost, or while another run is briefing the call (sweep 2026-12-26). "running": it
 * may still be going, so the button is held behind a read-only Check again until the route's time from the press is up;
 * "failed": the brief could not be read back, so the button is held behind a Try again that only reads; "none": read
 * after that time and not there, so the button offers Prepare it again anyway. `busy`: the route's 409 sentence.
 */
type PrepHold = { run: LostRun; phase: "running" | "failed" | "none"; busy: string | null };
type Prep = { briefing: boolean; hold: PrepHold | null; onPrepare: () => void; onCheck: () => Promise<unknown> };
/** The brief route's maxDuration (src/app/api/coach/remote/[id]/brief/route.ts). */
const BRIEF_ROUTE_MAX_S = 60;
const PREP_LOST_RUNNING =
  "The server has not answered yet, so the brief may still be being prepared. Use Check again in a minute to read it before preparing it again, so it is not run twice.";
/** The platform stopped the brief's run (504/408): held until the server lets go of it (review round 48). */
export const PREP_LOST_STOPPED = stoppedRunLine("Preparing the brief", "Prepare it now stays off");
/**
 * A lost answer on a route whose run claim the server's own post-call run also holds (the brief and summarize routes).
 * A timeout (504/408) never released that claim, and the next press clears it as stale only after the holder's window
 * plus the claim margin, so the hold lasts that long rather than this route's minute (review round 48).
 */
function markLostHeldByServer(run: LostRun, status: number | null): LostRun {
  const lost = markLost(run, status);
  return lost.timedOut ? markLost(holdForHolder(run, SESSION_RUN_HOLDER_MAX_S), status) : lost;
}
const PREP_LOST_UNREAD =
  "The server did not answer, so the brief may have been prepared, and it could not be read. Use Try again to read it before preparing it again, so it is not run twice.";
const PREP_LOST_NONE =
  "The server did not answer, and the brief read again is still not there after the time it could take, so it was probably not prepared. Press Prepare it again anyway to prepare it.";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "highlights", label: "Highlights" },
  { id: "coaching", label: "Coaching" },
  { id: "next", label: "Next Meeting" },
];

export function MacroCallView({ sessionId, onFullView, onSeek }: { sessionId: string; onFullView: () => void; onSeek?: (s: number) => void }) {
  const [tab, setTab] = useState<Tab>("highlights");
  const [b, setB] = useState<BriefRes | null>(null);
  const [failed, setFailed] = useState(false);
  // The route's own sentence when it refused the read (a signed-out read says to sign in again); null for a bare failure
  // (supervisor round 5: the notes lines never said why).
  const [failedReason, setFailedReason] = useState<string | null>(null);
  const [briefing, setBriefing] = useState(false);

  // A checklist save, a next-call date and Try again each read the notes again. Only the newest read counts, and a
  // reload that fails keeps the notes on screen with a line saying they may be out of date (supervisor 2026-12-24).
  const latest = useLatestOnly();
  const load = useCallback(async () => {
    const isLatest = latest();
    try {
      const next = await getJson<BriefRes>(`/api/coach/remote/${encodeURIComponent(sessionId)}/brief`, { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      setB(next);
      setFailed(false);
    } catch (e) {
      if (!isLatest()) return SUPERSEDED;
      setFailedReason(e instanceof ServerSaid ? e.message : null);
      setFailed(true);
    }
  }, [sessionId, latest]);
  useEffect(() => {
    void load();
  }, [load]);

  // Prepare it now is a paid AI run that stores the brief (sweep 2026-12-26). A lost answer used to say "Couldn't prepare
  // the brief." and free the button while the run could still be paying, so one more press paid twice. Now the stored
  // brief is read back: there → shown; not yet → the button is held until the route's time from the press is up.
  const [prepHold, setPrepHold] = useState<PrepHold | null>(null);
  const prepHoldRef = useRef<PrepHold | null>(null);
  // Kept in this tab per call (review round 49), so a reload inside the hold keeps Prepare it now off instead of pressing
  // into the server's claim. Any brief read back is the one asked for, so a kept hold is judged the same after a reload.
  const putPrepHold = (h: PrepHold | null) => {
    prepHoldRef.current = h;
    setPrepHold(h);
    // unsaved-result: none (the prep brief, its rewrite, the coaching and the follow-up drafts are stored and read back)
    keepRun("macro-prep", sessionId, h && h.phase !== "none" ? h.run : null, h?.busy != null);
  };
  useEffect(() => {
    const kept = readHold("macro-prep", sessionId);
    if (!kept || prepHoldRef.current) return;
    const h: PrepHold = { run: runOfHold(kept), phase: "running", busy: kept.busy ? BUSY_RUN_LINE : null };
    prepHoldRef.current = h;
    setPrepHold(h);
  }, [sessionId]);
  const preparingRef = useRef(false);
  const readPrep = async (): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/brief`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const d = (await r.json()) as BriefRes;
      // The page showed no brief for this call's current transcript before the press (Prepare it now shows only then),
      // so any brief now is the one asked for, whichever run stored it: it is shown and nothing more is paid for.
      if (d?.brief) {
        setB(d);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  };
  const settlePrep = (h: PrepHold, read: LostRead) => {
    if (prepHoldRef.current !== h) return;
    const v = lostVerdict(read, h.run);
    if (v === "new") return putPrepHold(null);
    putPrepHold({ ...h, phase: v });
  };
  const checkPrep = async () => {
    const h = prepHoldRef.current;
    if (!h || h.phase === "none") return;
    settlePrep(h, await readPrep());
  };
  // A running hold reads the brief again once the route's time from the press is up, so the button is freed then.
  useEffect(() => {
    if (!prepHold || prepHold.phase !== "running") return;
    const t = setTimeout(() => void checkPrep(), Math.max(0, lostRunEndsAt(prepHold.run) - Date.now()) + 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checkPrep reads the hold from its ref
  }, [prepHold]);
  const prepare = async () => {
    if (preparingRef.current || (prepHoldRef.current && prepHoldRef.current.phase !== "none")) return;
    preparingRef.current = true;
    setBriefing(true);
    putPrepHold(null);
    setB((prev) => (prev ? { ...prev, reason: undefined } : prev));
    const run = startLostRun(BRIEF_ROUTE_MAX_S);
    try {
      let r: Response;
      try {
        r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/brief`, { method: "POST" });
      } catch {
        // No answer: the brief may have been prepared, or may still be. Read it before offering another paid run.
        const h: PrepHold = { run, phase: "running", busy: null };
        putPrepHold(h);
        return settlePrep(h, await readPrep());
      }
      const d = (await r.json().catch(() => null)) as (BriefRes & { error?: string; building?: boolean }) | null;
      const busy = busyRunSentence(r.status, d);
      // The claim may be the server's own post-call run's, which lasts its own window (review round 48): held that long.
      if (busy) return putPrepHold({ run: holdForHolder(run, SESSION_RUN_HOLDER_MAX_S), phase: "running", busy });
      if ((r.ok && !d) || answerMayHaveLanded(r.status, d)) {
        const h: PrepHold = { run: markLostHeldByServer(run, r.status), phase: "running", busy: null };
        putPrepHold(h);
        return settlePrep(h, await readPrep());
      }
      if (!r.ok || !d) {
        const said = isSignedOut(r.status, d) ? SIGNED_OUT : typeof d?.error === "string" ? d.error : "Couldn't prepare the brief.";
        return setB((prev) => (prev ? { ...prev, reason: said } : prev));
      }
      setB(d);
    } finally {
      preparingRef.current = false;
      setBriefing(false);
    }
  };
  const prep: Prep = { briefing, hold: prepHold, onPrepare: () => void prepare(), onCheck: checkPrep };

  return (
    <section className="rounded-xl border border-default bg-surface" aria-label="This call">
      <div role="tablist" aria-label="Call views" className="flex border-b border-default">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 border-b-2 px-2 py-2.5 text-sm ${tab === t.id ? "border-brand font-semibold text-primary" : "border-transparent text-muted hover:text-primary"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="space-y-4 p-4" role="tabpanel">
        {failed && b && (
          <LoadFailedLine onRetry={() => load()} className="text-[11px] text-muted">
            {failedReason ? `${failedReason} ` : "Couldn't refresh this call's notes. "}What is shown is from the last load and may be out of date.
          </LoadFailedLine>
        )}
        {failed && !b ? (
          <LoadFailedLine onRetry={() => load()}>Couldn&apos;t load this call&apos;s notes{loadErrorSuffix(failedReason, "this call's notes")}.</LoadFailedLine>
        ) : !b ? (
          <p className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…
          </p>
        ) : b.available === false ? (
          <p className="text-xs text-secondary">{b.reason ?? "Not available yet."}</p>
        ) : tab === "highlights" ? (
          <Highlights sessionId={sessionId} b={b} prep={prep} onChanged={() => void load()} />
        ) : tab === "coaching" ? (
          <>
            <Coaching sessionId={sessionId} isOwner={b.isOwner === true} onSeek={onSeek} />
            {/* The coaching loop lives here too: a rep reads what their manager sent; a manager answers a feedback
                request from the inbox without leaving Macro Mode (the inbox links to this page). */}
            <RemoteCallComments sessionId={sessionId} onSeek={onSeek} />
          </>
        ) : (
          <NextMeeting sessionId={sessionId} b={b} prep={prep} onChanged={() => void load()} />
        )}
        <p className="border-t border-subtle pt-3 text-right">
          <button type="button" onClick={onFullView} className="text-[11px] text-muted underline-offset-2 hover:text-primary hover:underline">
            Show the full call page
          </button>
        </p>
      </div>
    </section>
  );
}

function H({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{children}</h3>;
}

function NoBrief({ prep, reason }: { prep: Prep; reason?: string }) {
  const { briefing, hold, onPrepare, onCheck } = prep;
  const held = hold !== null && hold.phase !== "none";
  return (
    <div className="rounded-lg border border-dashed border-default p-3 text-xs text-secondary">
      <p>The key points, next steps and next-meeting plan are prepared once the call is transcribed.</p>
      {reason && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{reason}</p>}
      {hold?.phase === "running" && !briefing && (
        <StillRunningLine onCheck={onCheck} className="mt-1 text-amber-700 dark:text-amber-300">{hold.busy ?? (hold.run.timedOut ? `${PREP_LOST_STOPPED} ${comesBackSentence(lostRunEndsAt(hold.run))}` : PREP_LOST_RUNNING)}</StillRunningLine>
      )}
      {hold?.phase === "failed" && !briefing && (
        <LoadFailedLine onRetry={onCheck} className="mt-1 text-amber-700 dark:text-amber-300">{hold.busy ? BUSY_RUN_UNREAD : PREP_LOST_UNREAD}</LoadFailedLine>
      )}
      {hold?.phase === "none" && !briefing && (
        <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">{hold.busy ? BUSY_RUN_NONE : PREP_LOST_NONE}</p>
      )}
      <button
        type="button"
        onClick={onPrepare}
        disabled={briefing || held}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
      >
        {briefing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
        {hold?.phase === "none" ? "Prepare it again anyway" : "Prepare it now"}
      </button>
    </div>
  );
}

/* ── Highlights ─────────────────────────────────────────────────────────────────────────────── */

function Highlights({ sessionId, b, prep, onChanged }: { sessionId: string; b: BriefRes; prep: Prep; onChanged: () => void }) {
  // "failed" is its own state (2026-11-23): each route answers "none yet" with 200 + null and an error with a non-200,
  // so a failed read is never shown as "not ready yet".
  const [summary, setSummary] = useState<string | null | undefined | "failed">(undefined);
  // Bumped by Try again: the brief is read again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/sales-session/${encodeURIComponent(sessionId)}/summarize`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { summary?: string | null }) => live && setSummary(d.summary ?? null))
      .catch(() => live && setSummary("failed"));
    return () => {
      live = false;
    };
  }, [sessionId, attempt]);

  return (
    <div className="space-y-4">
      {/* One pipeline control for every remote call view (CallPipelineLink, 2026-11-23): existing prospect or new. */}
      <CallPipelineLink sessionId={sessionId} onLinked={onChanged} />
      <CallContacts sessionId={sessionId} />
      <div>
        <H>Call brief</H>
        {summary === undefined ? (
          <p className="text-xs text-muted">Loading…</p>
        ) : summary === "failed" ? (
          <LoadFailedLine onRetry={() => { setSummary(undefined); setAttempt((n) => n + 1); }}>Couldn&apos;t load the call brief.</LoadFailedLine>
        ) : summary ? (
          <CallBriefText sessionId={sessionId} text={summary} onRewritten={setSummary} />
        ) : (
          <p className="text-xs text-secondary">The brief appears once the call is transcribed and analyzed.</p>
        )}
      </div>
      {!b.brief ? (
        <NoBrief prep={prep} reason={b.reason} />
      ) : (
        <>
          <div>
            <H>Key points</H>
            {b.brief.keyPoints.length ? (
              <ol className="list-decimal space-y-1 pl-5 text-sm text-primary">
                {b.brief.keyPoints.map((k, i) => (
                  <li key={i}>{k.text}</li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-secondary">Nothing stood out enough to list.</p>
            )}
          </div>
          <div>
            <H>Next steps</H>
            {b.brief.nextSteps.length ? (
              <ul className="space-y-1 text-sm text-primary">
                {b.brief.nextSteps.map((k, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                    {k.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-secondary">No next step was agreed on the call.</p>
            )}
          </div>
        </>
      )}
      <FollowUp sessionId={sessionId} />
    </div>
  );
}

/**
 * The call brief, short and plain (founder 2026-12-24, from the client and the referrer: "too long and AI", and "a
 * collapse button for minimize"). It opens minimized to its first lines, with Show full brief / Minimize, and the
 * choice is remembered on this browser. A brief written before the shorter prompt is shown without its markup
 * (plainBrief) and offers Rewrite it shorter, which writes only the brief again.
 */
const BRIEF_OPEN_KEY = "elostate.callBrief.open";
const BRIEF_CLAMP_CHARS = 260;
const BRIEF_LOST_NONE = "The server did not answer, and the brief was not rewritten. Press Rewrite it shorter when you are ready.";
const BRIEF_LOST_UNREAD =
  "The server did not answer, so the brief may have been rewritten, and it could not be read. Rewrite it shorter waits, because pressing it again would run it twice if it went.";
const BRIEF_LOST_RUNNING =
  "The server has not answered yet, so the brief may still be being rewritten. Use Check again in a minute to read it before rewriting again, so it is not run twice.";
/** The platform stopped the rewrite's run (504/408): held until the server lets go of it (review round 48). */
export const BRIEF_LOST_STOPPED = stoppedRunLine("Rewriting the brief", "Rewrite it shorter stays off");
/** The summarize route's maxDuration (src/app/api/coach/sales-session/[id]/summarize/route.ts). */
const SUMMARIZE_MAX_S = 60;
function CallBriefText({ sessionId, text, onRewritten }: { sessionId: string; text: string; onRewritten: (s: string) => void }) {
  const shown = plainBrief(text);
  const long = shown.length > BRIEF_CLAMP_CHARS || shown.includes("\n");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(BRIEF_OPEN_KEY) === "1");
    } catch {
      /* storage unavailable: starts minimized */
    }
  }, []);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(BRIEF_OPEN_KEY, next ? "1" : "0");
    } catch {
      /* not remembered */
    }
  };
  const [rewriting, setRewriting] = useState(false);
  const rewritingRef = useRef(false);
  const [rewriteErr, setRewriteErr] = useState<string | null>(null);
  const [rewriteSaid, setRewriteSaid] = useState<string | null>(null);
  // Each rewrite is a paid AI run that stores a new brief, so a lost answer is read back before the button is offered
  // again: the brief on screen before the press is what a new one is told apart from. A failed read holds the button
  // behind a Try again that only reads.
  const lostBeforeRef = useRef(text);
  // "failed": the read-back failed; "running": the rewrite may still be going (review round 43: a read straight after a
  // lost answer freed the button while the run was still paying). `busy`: the brief or the full summary was already being
  // written for this call (the two share one claim), so this press paid for nothing and the route's sentence shows.
  const [lostHeld, setLostHeld] = useState<null | "failed" | "running">(null);
  const lostRunRef = useRef<LostRun | null>(null);
  const busyRef = useRef<string | null>(null);
  const [busyLine, setBusyLine] = useState<string | null>(null);
  // The platform stopped the run (504/408), so the held line says so (review round 48), and when it comes back: this is
  // the hold's end, or false (review round 49).
  const [lostStopped, setLostStopped] = useState<number | false>(false);
  // A stopped rewrite is kept in this tab per call (review round 49), so a reload inside its hold keeps Rewrite it
  // shorter off. Only a stopped run is kept: it rewrote nothing, so the brief on screen after the reload is the one a new
  // brief is told apart from. A rewrite that may still be going is not kept: its brief shows when it lands, and a press
  // meanwhile gets the route's true "still being worked on".
  useEffect(() => {
    const kept = readHold("macro-brief-rewrite", sessionId);
    if (!kept || lostRunRef.current) return;
    lostRunRef.current = runOfHold(kept);
    lostBeforeRef.current = text;
    setLostStopped(lostRunEndsAt(lostRunRef.current));
    setLostHeld("running");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per call: the brief shown then is the one to compare
  }, [sessionId]);
  const readLost = async (): Promise<"new" | "none" | "failed"> => {
    try {
      const r = await fetch(`/api/coach/sales-session/${encodeURIComponent(sessionId)}/summarize`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const d = (await r.json()) as { summary?: string | null };
      if (d.summary && d.summary !== lostBeforeRef.current) {
        onRewritten(d.summary);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  };
  const settleLost = (seen: LostRead) => {
    const v = lostVerdict(seen, lostRunRef.current);
    const busy = busyRef.current;
    setLostHeld(v === "failed" || v === "running" ? v : null);
    if (v === "new" || v === "none") {
      busyRef.current = null;
      setBusyLine(null);
      keepRun("macro-brief-rewrite", sessionId, null);
    }
    setRewriteSaid(v === "none" ? (busy ? BUSY_RUN_NONE : BRIEF_LOST_NONE) : v === "new" ? "The brief was rewritten." : null);
  };
  const checkLost = async () => settleLost(await readLost());
  const rewrite = async () => {
    if (rewritingRef.current || lostHeld) return;
    rewritingRef.current = true;
    setRewriting(true);
    setRewriteErr(null);
    setRewriteSaid(null);
    lostBeforeRef.current = text;
    lostRunRef.current = startLostRun(SUMMARIZE_MAX_S);
    busyRef.current = null;
    setBusyLine(null);
    setLostStopped(false);
    try {
      let r: Response;
      try {
        r = await fetch(`/api/coach/sales-session/${encodeURIComponent(sessionId)}/summarize?only=summary`, { method: "POST" });
      } catch {
        // No answer: the new brief may have been written and stored. Read it before offering another paid run.
        settleLost(await readLost());
        return;
      }
      const d = (await r.json().catch(() => null)) as { summary?: string; error?: string; building?: boolean } | null;
      const busy = busyRunSentence(r.status, d);
      if (r.ok && d?.summary) onRewritten(d.summary);
      else if (busy) {
        // Already being written (review round 43): its sentence, and a Check again that only reads. The server's own
        // post-call run may hold this claim, so the hold lasts its window, not this route's minute (review round 46).
        if (lostRunRef.current) lostRunRef.current = holdForHolder(lostRunRef.current, SESSION_RUN_HOLDER_MAX_S);
        busyRef.current = busy;
        setBusyLine(busy);
        setLostHeld("running");
      }
      // A 2xx whose body was cut off, or a gateway page or timeout with no sentence: the brief may have been written.
      else if (r.ok || answerMayHaveLanded(r.status, d)) {
        if (lostRunRef.current) lostRunRef.current = markLostHeldByServer(lostRunRef.current, r.status);
        setLostStopped(lostRunRef.current?.timedOut ? lostRunEndsAt(lostRunRef.current) : false);
        if (lostRunRef.current?.timedOut) keepRun("macro-brief-rewrite", sessionId, lostRunRef.current);
        settleLost(await readLost());
      }
      // A sign-in that ended says the one signed-out sentence every screen uses, not the route's "Not authenticated."
      // (supervisor round 20).
      else if (isSignedOut(r.status, d)) setRewriteErr(SIGNED_OUT);
      else setRewriteErr(typeof d?.error === "string" ? d.error : "The brief couldn't be rewritten. Try again in a moment.");
    } finally {
      rewritingRef.current = false;
      setRewriting(false);
    }
  };
  return (
    <div>
      <p className={`whitespace-pre-line text-sm leading-relaxed text-primary ${long && !open ? "line-clamp-3" : ""}`}>{shown}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 text-xs">
        {long && (
          <button type="button" onClick={toggle} aria-expanded={open} className="inline-flex min-h-[44px] items-center font-semibold text-brand hover:underline">
            {open ? "Minimize" : "Show full brief"}
          </button>
        )}
        {briefWords(shown) > LONG_BRIEF_WORDS && (
          <button type="button" onClick={() => void rewrite()} disabled={rewriting || lostHeld !== null} className="inline-flex min-h-[44px] items-center text-secondary hover:text-primary hover:underline disabled:opacity-60">
            {rewriting ? "Rewriting…" : "Rewrite it shorter"}
          </button>
        )}
      </div>
      {rewriteErr && <p role="alert" className="mt-1 text-xs text-red-400">{rewriteErr}</p>}
      {rewriteSaid && <p role="status" className="mt-1 text-xs text-secondary">{rewriteSaid}</p>}
      {lostHeld === "failed" && !rewriting && (
        <LoadFailedLine onRetry={checkLost} className="mt-1 text-xs text-amber-700 dark:text-amber-300">{busyLine ? BUSY_RUN_UNREAD : BRIEF_LOST_UNREAD}</LoadFailedLine>
      )}
      {lostHeld === "running" && !rewriting && (
        <StillRunningLine onCheck={checkLost} className="mt-1 text-xs text-amber-700 dark:text-amber-300">{busyLine ?? (lostStopped ? `${BRIEF_LOST_STOPPED} ${comesBackSentence(lostStopped)}` : BRIEF_LOST_RUNNING)}</StillRunningLine>
      )}
    </div>
  );
}

type Draft = { id: string | null; channel: "email" | "text"; subject: string | null; body: string; createdAt: string };

/** The longest the send-to-CRM route can run on our host (300 s), plus a little. */
const CRM_SEND_WINDOW_MS = 310_000;
/** The follow-up route's maxDuration (src/app/api/coach/remote/[id]/followup/route.ts). */
const FOLLOWUP_ROUTE_MAX_S = 60;
const draftWhat = (c: "email" | "text") => (c === "email" ? "email draft" : "text draft");
const draftVerb = (c: "email" | "text") => (c === "email" ? "Draft an email" : "Draft a text");
const followupLostRunning = (c: "email" | "text") =>
  `The server has not answered yet, so the ${draftWhat(c)} may still be being written. Use Check again in a minute to read your drafts before drafting again, so it is not run twice.`;
/** The platform stopped the draft's run (504/408): held until the server lets go of it (review round 48). */
export const followupLostStopped = (c: "email" | "text") => stoppedRunLine(`Writing the ${draftWhat(c)}`, `${draftVerb(c)} stays off`);
const followupLostUnread = (c: "email" | "text") =>
  `The server did not answer, so the ${draftWhat(c)} may have been written, and your drafts could not be read. Use Try again to read them before drafting again, so it is not run twice.`;
const followupLostNone = (c: "email" | "text") =>
  `The server did not answer, and your drafts read again show no new ${draftWhat(c)} after the time it could take, so it was probably not written. Press ${draftVerb(c)} again anyway to write it.`;
/**
 * A follow-up draft whose answer was lost, or that another press is already writing (sweep 2026-12-26). `before`: the
 * ids of the drafts on screen before the press, or null when they never loaded (then a draft's creation time decides).
 * The phases are Prepare it now's (PrepHold).
 */
type DraftHold = { channel: "email" | "text"; run: LostRun; before: Set<string> | null; phase: "running" | "failed" | "none"; busy: string | null };

function FollowUp({ sessionId }: { sessionId: string }) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState<"email" | "text" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // "Send to CRM" (0330; the PDF's "API integration (SalesForce/whatever platform the company uses)").
  // "unsure": no answer and the press could not be found queued, so the button turns into a deliberate "Send again
  // anyway" beside "Check again"; "checking": that look is running.
  const [crm, setCrm] = useState<{ state: "idle" | "sending" | "sent" | "failed" | "unsure" | "checking"; note?: string }>({ state: "idle" });
  const crmSendingRef = useRef(false);
  // Each press carries its own id, kept in the queued delivery, so a lost answer is checked for that press alone: a
  // colleague's send of the same call is not this one, and a POST still running is "not there yet" (cross-exam round 35).
  // Every press whose answer was lost is kept, with when it went: an earlier press can land after a later one, so Check
  // again looks for all of them, and any one found means it went (cross-exam round 37, D6).
  const crmUnconfirmedRef = useRef<Array<{ id: string; sentAt: number }>>([]);
  // How many deliveries this press queued, or null when that could not be read.
  const crmFound = async (requestId: string): Promise<number | null> => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/send-to-crm?requestId=${encodeURIComponent(requestId)}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as { deliveries?: unknown } | null;
      return r.ok && typeof j?.deliveries === "number" ? j.deliveries : null;
    } catch {
      return null;
    }
  };
  // Every unconfirmed press read; the total queued, or null when any read failed and none was found.
  const crmFoundAny = async (): Promise<number | null> => {
    let total = 0;
    let unreadable = false;
    for (const p of crmUnconfirmedRef.current) {
      const n = await crmFound(p.id);
      if (n === null) unreadable = true;
      else total += n;
    }
    return total > 0 ? total : unreadable ? null : 0;
  };
  const CRM_LOST_SENT = "Sent to your CRM: the server's answer was lost, but the delivery is queued. It reaches your company's connection within a few minutes.";
  // "Not sent" only once every lost press is past the longest time the send route can run (our host's 300 s limit, plus
  // a little): before that, a press still running on the server is queued a moment later (cross-exam round 37, D6).
  const crmLostResult = (found: number | null, after: "press" | "check") => {
    if (found !== null && found > 0) {
      crmUnconfirmedRef.current = [];
      return setCrm({ state: "sent", note: CRM_LOST_SENT });
    }
    if (found === 0 && crmUnconfirmedRef.current.every((p) => Date.now() - p.sentAt >= CRM_SEND_WINDOW_MS)) {
      crmUnconfirmedRef.current = [];
      return setCrm({ state: "failed", note: "It was not sent: the delivery never reached the queue. You can send it again." });
    }
    if (found === 0) {
      return setCrm({
        state: "unsure",
        note: `${after === "press" ? "The server did not answer, and" : "Still not found:"} the delivery is not in the queue yet, but it may still be on its way. Press Check again in a moment; sending again sends it twice if it went.`,
      });
    }
    return setCrm({
      state: "unsure",
      note: `${after === "press" ? "The server did not answer, so it may have been sent, and that could not be checked." : "It could not be checked just now, so it may have been sent."} Look in your CRM first: sending again sends it twice if it went.`,
    });
  };
  const sendToCrm = async () => {
    if (crmSendingRef.current) return;
    crmSendingRef.current = true;
    setCrm({ state: "sending" });
    const requestId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    const sentAt = Date.now();
    try {
      const r = await sendJson(`/api/coach/remote/${sessionId}/send-to-crm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      });
      // No answer: the delivery may be queued already, and every press queues another, so "try again" sent the call to
      // the company's CRM twice (supervisor round 28). This press is looked up by its id: found means it went; not
      // found yet or unreadable keeps sending again a deliberate second press.
      if (r.unknown) {
        crmUnconfirmedRef.current = [...crmUnconfirmedRef.current, { id: requestId, sentAt }];
        return crmLostResult(await crmFoundAny(), "press");
      }
      if (!r.ok) {
        const said = (r.j as { error?: string } | null)?.error ?? "Couldn't send it. Try again.";
        // An earlier press whose answer was lost may still have gone, so it stays one Check again away.
        if (crmUnconfirmedRef.current.length > 0) return setCrm({ state: "unsure", note: `${said} An earlier press may still have gone: press Check again before sending.` });
        return setCrm({ state: "failed", note: said });
      }
      crmUnconfirmedRef.current = [];
      setCrm({ state: "sent", note: "Sent to your CRM — the brief, key points, next steps and follow-up go to your company's connection within a few minutes." });
    } finally {
      crmSendingRef.current = false;
    }
  };
  const checkCrm = async () => {
    if (crmUnconfirmedRef.current.length === 0 || crmSendingRef.current) return;
    crmSendingRef.current = true;
    setCrm((c) => ({ state: "checking", note: c.note }));
    try {
      crmLostResult(await crmFoundAny(), "check");
    } finally {
      crmSendingRef.current = false;
    }
  };
  // Whether the earlier drafts loaded, so a lost answer's new draft can be told apart from them by id.
  const listedRef = useRef(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/followup`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { drafts?: Draft[] }) => {
        if (!live) return;
        listedRef.current = true;
        setDrafts(d.drafts ?? []);
      })
      .catch(() => live && setErr("Couldn't load earlier drafts. New ones still work."));
    return () => {
      live = false;
    };
  }, [sessionId]);
  // Each draft is a paid AI run that the server stores (sweep 2026-12-26). A lost answer used to say "Couldn't write the
  // follow-up." and free the button while the run could still be paying, so one more press paid for a second draft. Now
  // the drafts are read back: a new one of that channel is shown; none yet holds that button until the route's time is up.
  // One hold per channel: an email and a text are two different runs, and holding one never frees the other.
  type Holds = Partial<Record<"email" | "text", DraftHold>>;
  const [holds, setHolds] = useState<Holds>({});
  const holdsRef = useRef<Holds>({});
  // Kept in this tab per call and channel (review round 49), so a reload inside a hold keeps that button off. A kept hold
  // comes back without the drafts listed before the press, so a draft's creation time against the press decides.
  const putHold = (c: "email" | "text", h: DraftHold | null) => {
    const next = { ...holdsRef.current };
    if (h) next[c] = h;
    else delete next[c];
    holdsRef.current = next;
    setHolds(next);
    keepRun("macro-followup", `${sessionId}:${c}`, h && h.phase !== "none" ? h.run : null, h?.busy != null);
  };
  useEffect(() => {
    const next = { ...holdsRef.current };
    for (const c of ["email", "text"] as const) {
      const kept = next[c] ? null : readHold("macro-followup", `${sessionId}:${c}`);
      if (kept) next[c] = { channel: c, run: runOfHold(kept), before: null, phase: "running", busy: kept.busy ? BUSY_RUN_LINE : null };
    }
    holdsRef.current = next;
    setHolds(next);
  }, [sessionId]);
  const writingRef = useRef(false);
  const readDrafts = async (h: DraftHold): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/followup`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const d = (await r.json()) as { drafts?: Draft[] };
      if (!Array.isArray(d?.drafts)) return "failed";
      const list = d.drafts;
      const made = list.some((x) => {
        if (x.channel !== h.channel || !x.id) return false;
        const since = madeSincePress(x.createdAt, h.run.pressedAt);
        return h.before ? !h.before.has(x.id) && since !== false : since === true;
      });
      if (!made) return "none";
      listedRef.current = true;
      setDrafts(list);
      return "new";
    } catch {
      return "failed";
    }
  };
  const settleHold = (h: DraftHold, read: LostRead) => {
    if (holdsRef.current[h.channel] !== h) return;
    const v = lostVerdict(read, h.run);
    if (v === "new") return putHold(h.channel, null);
    putHold(h.channel, { ...h, phase: v });
  };
  const checkHold = async (c: "email" | "text") => {
    const h = holdsRef.current[c];
    if (!h || h.phase === "none") return;
    settleHold(h, await readDrafts(h));
  };
  // A running hold reads the drafts again once the route's time from the press is up, so the button is freed then.
  useEffect(() => {
    const timers = (["email", "text"] as const).flatMap((c) => {
      const h = holds[c];
      if (!h || h.phase !== "running") return [];
      return [setTimeout(() => void checkHold(c), Math.max(0, lostRunEndsAt(h.run) - Date.now()) + 50)];
    });
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checkHold reads the holds from their ref
  }, [holds]);
  const heldChannel = (c: "email" | "text") => !!holds[c] && holds[c]!.phase !== "none";
  const write = async (channel: "email" | "text") => {
    if (writingRef.current || heldChannel(channel)) return;
    writingRef.current = true;
    setBusy(channel);
    setErr(null);
    putHold(channel, null);
    const run = startLostRun(FOLLOWUP_ROUTE_MAX_S);
    const before = listedRef.current ? new Set(drafts.map((x) => x.id).filter((x): x is string => !!x)) : null;
    try {
      let r: Response;
      try {
        r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/followup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ channel }),
        });
      } catch {
        // No answer: the draft may have been written, or may still be. Read the drafts before offering another paid run.
        const h: DraftHold = { channel, run, before, phase: "running", busy: null };
        putHold(channel, h);
        return settleHold(h, await readDrafts(h));
      }
      const d = (await r.json().catch(() => null)) as { draft?: Draft; error?: string; building?: boolean } | null;
      const busyLine = busyRunSentence(r.status, d);
      if (busyLine) return putHold(channel, { channel, run, before, phase: "running", busy: busyLine });
      if ((r.ok && !d?.draft) || answerMayHaveLanded(r.status, d)) {
        const h: DraftHold = { channel, run: markLost(run, r.status), before, phase: "running", busy: null };
        putHold(channel, h);
        return settleHold(h, await readDrafts(h));
      }
      if (!r.ok || !d?.draft) return setErr(isSignedOut(r.status, d) ? SIGNED_OUT : typeof d?.error === "string" ? d.error : "Couldn't write the follow-up.");
      const made = d.draft;
      setDrafts((p) => [made, ...p]);
    } finally {
      writingRef.current = false;
      setBusy(null);
    }
  };
  const copy = async (d: Draft) => {
    try {
      await navigator.clipboard.writeText(d.subject ? `Subject: ${d.subject}\n\n${d.body}` : d.body);
      setCopied(d.createdAt);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setErr("Couldn't copy — select the text and copy it instead.");
    }
  };
  const latest = drafts[0];
  return (
    <div className="border-t border-subtle pt-4">
      <H>Follow up</H>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void write("email")} disabled={!!busy || heldChannel("email")} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy === "email" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
          {holds.email?.phase === "none" ? "Draft an email again anyway" : "Draft an email"}
        </button>
        <button type="button" onClick={() => void write("text")} disabled={!!busy || heldChannel("text")} className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs text-primary hover:border-brand disabled:opacity-50">
          {busy === "text" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <MessageSquareText className="h-3.5 w-3.5" aria-hidden />}
          {holds.text?.phase === "none" ? "Draft a text again anyway" : "Draft a text"}
        </button>
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
      {(["email", "text"] as const).map((c) => {
        const h = holds[c];
        if (!h || busy === c) return null;
        return h.phase === "running" ? (
          <StillRunningLine key={c} onCheck={() => checkHold(c)} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{h.busy ?? (h.run.timedOut ? `${followupLostStopped(c)} ${comesBackSentence(lostRunEndsAt(h.run))}` : followupLostRunning(c))}</StillRunningLine>
        ) : h.phase === "failed" ? (
          <LoadFailedLine key={c} onRetry={() => checkHold(c)} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{h.busy ? BUSY_RUN_UNREAD : followupLostUnread(c)}</LoadFailedLine>
        ) : (
          <p key={c} role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{h.busy ? BUSY_RUN_NONE : followupLostNone(c)}</p>
        );
      })}
      {latest && (
        <div className="mt-3 rounded-lg border border-default bg-base/40 p-3">
          <p className="text-[11px] text-muted">
            {latest.channel === "email" ? "Email" : "Text"} draft · edit it, then send it from your own email or phone.
          </p>
          {latest.subject && <p className="mt-1 text-sm font-semibold text-primary">{latest.subject}</p>}
          <p className="mt-1 whitespace-pre-wrap text-sm text-primary">{latest.body}</p>
          <button type="button" onClick={() => void copy(latest)} className="mt-2 inline-flex items-center gap-1 text-xs text-secondary hover:text-primary">
            {copied === latest.createdAt ? <Check className="h-3.5 w-3.5" aria-hidden /> : <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />}
            {copied === latest.createdAt ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void sendToCrm()}
          disabled={crm.state === "sending" || crm.state === "sent" || crm.state === "checking"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs text-primary hover:border-brand disabled:opacity-50"
        >
          {crm.state === "sending" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {crm.state === "sent" ? "Sent to CRM" : crm.state === "unsure" || crm.state === "checking" ? "Send again anyway" : "Send to CRM"}
        </button>
        {(crm.state === "unsure" || crm.state === "checking") && (
          <button
            type="button"
            onClick={() => void checkCrm()}
            disabled={crm.state === "checking"}
            className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs text-primary hover:border-brand disabled:opacity-50"
          >
            {crm.state === "checking" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {crm.state === "checking" ? "Checking…" : "Check again"}
          </button>
        )}
        {crm.note && <p role="status" className={`text-[11px] ${crm.state === "failed" || crm.state === "unsure" || crm.state === "checking" ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>{crm.note}</p>}
      </div>
    </div>
  );
}

/* ── Coaching ───────────────────────────────────────────────────────────────────────────────── */

type Review = { strengths: Array<{ point: string; example: string }>; growthAreas: Array<{ opportunity: string; nextStep: string }>; closing?: string };
/** The review route's maxDuration (src/app/api/coach/sales-session/review/route.ts). */
const REVIEW_ROUTE_MAX_S = 300;
const COACHING_LOST_NONE = "The server did not answer, and no coaching was saved. Prepare it again when you are ready.";
const COACHING_LOST_UNREAD =
  "The server did not answer, so your coaching may have been written, and it could not be read. Use Try again to read it before preparing it again, so it is not run twice.";
const COACHING_LOST_RUNNING =
  "The server has not answered yet, so your coaching may still be being written. Use Check again in a minute to read it before preparing it again, so it is not run twice.";
/** The platform stopped the coaching run (504/408): held until the server lets go of it (review round 48). */
export const COACHING_LOST_STOPPED = stoppedRunLine("Writing your coaching", "Prepare my coaching stays off");
/** The held line for a run that may still be going, or that stopped, with when it comes back (review round 49). */
const coachingRunningLine = (run: LostRun | null) =>
  run?.timedOut ? `${COACHING_LOST_STOPPED} ${comesBackSentence(lostRunEndsAt(run))}` : COACHING_LOST_RUNNING;

/** isOwner (pre-Zoom review 2026-12-01): a manager reading a rep's call sees neutral wording and no "Prepare my coaching"
 *  — a paid AI run the rep starts for their own call. */
function Coaching({ sessionId, isOwner, onSeek }: { sessionId: string; isOwner: boolean; onSeek?: (s: number) => void }) {
  // "failed" is its own state (2026-11-23). A failed review read used to show "Prepare my coaching" — a paid AI review
  // for a call that may already have one — and a failed score read said the score "appears once the call is scored".
  // The score route's stored pitch (the same read the score panel uses); sectionPoints and the element rows feed Base by section.
  type Pitch = Pick<StoredPitch, "base" | "bonus" | "total" | "elements" | "sectionPoints" | "deliveryScaled">;
  const [score, setScore] = useState<Pitch | null | undefined | "failed">(undefined);
  // A call started as one the rubric does not cover (0565): never scored, so no "appears once scored" promise.
  const [rubricOff, setRubricOff] = useState(false);
  const [review, setReview] = useState<Review | null | undefined | "failed">(undefined);
  // Try again reads again only the part that failed (cross-exam 2026-12-24): re-reading a review that loaded could
  // turn it into "Couldn't load", and could land after "Prepare my coaching" stored a new one.
  const [scoreAttempt, setScoreAttempt] = useState(0);
  const [reviewAttempt, setReviewAttempt] = useState(0);
  const retry = () => {
    if (score === "failed") {
      setScore(undefined);
      setScoreAttempt((n) => n + 1);
    }
    if (review === "failed") {
      setReview(undefined);
      setReviewAttempt((n) => n + 1);
    }
  };
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  // A coaching run whose answer was lost, or one already being written for this call (review round 43): the paid button
  // is held behind a read-only Check again until a read shows the coaching, or shows nothing once the route's time is up.
  // Before, a lost answer said "Couldn't prepare your coaching" and the button ran it again, and a 409 said "Try again".
  const [hold, setHold] = useState<null | { phase: "failed" | "running"; line: string; busy: boolean }>(null);
  const holdRunRef = useRef<LostRun | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/coach/sales-session/pitch-score?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { pitch?: Pitch | null; rubricOff?: boolean }) => {
        if (!live) return;
        setRubricOff(d.rubricOff === true);
        setScore(d.pitch ?? null);
      })
      .catch(() => live && setScore("failed"));
    return () => {
      live = false;
    };
  }, [sessionId, scoreAttempt]);
  useEffect(() => {
    let live = true;
    // A review already on screen (one "Prepare my coaching" just stored) is never replaced by an empty or failed read.
    const has = (r: Review | null | undefined | "failed"): r is Review => !!r && r !== "failed";
    fetch(`/api/coach/sales-session/review?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { review?: Review | null }) => live && setReview((cur) => (d.review ? d.review : has(cur) ? cur : null)))
      .catch(() => live && setReview((cur) => (has(cur) ? cur : "failed")));
    return () => {
      live = false;
    };
  }, [sessionId, reviewAttempt]);
  // A read of the stored coaching after a lost or busy run. The page shows none before the press, so any stored coaching
  // is new.
  const readBack = async (): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/sales-session/review?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const d = (await r.json()) as { review?: Review | null };
      if (d.review) {
        setReview(d.review);
        return "new";
      }
      return "none";
    } catch {
      return "failed";
    }
  };
  // Kept in this tab per call (review round 49), so a reload inside the hold keeps Prepare my coaching off. Any coaching
  // read back is new (the page shows none before the press), so a kept hold is judged the same after a reload.
  const keepCoaching = (held: boolean, busy: boolean) => keepRun("macro-coaching", sessionId, held ? holdRunRef.current : null, busy);
  useEffect(() => {
    const kept = readHold("macro-coaching", sessionId);
    if (!kept || holdRunRef.current) return;
    holdRunRef.current = runOfHold(kept);
    setHold({ phase: "running", busy: kept.busy === true, line: kept.busy ? BUSY_RUN_LINE : coachingRunningLine(holdRunRef.current) });
  }, [sessionId]);
  const settleHold = (seen: LostRead, wasBusy: boolean, busyLine: string) => {
    const v = lostVerdict(seen, holdRunRef.current);
    keepCoaching(v === "running" || v === "failed", wasBusy);
    if (v === "new") return setHold(null);
    if (v === "none") {
      setHold(null);
      return setErr(wasBusy ? BUSY_RUN_NONE : COACHING_LOST_NONE);
    }
    setErr(null);
    setHold({
      phase: v,
      busy: wasBusy,
      line: v === "failed" ? (wasBusy ? BUSY_RUN_UNREAD : COACHING_LOST_UNREAD) : wasBusy ? busyLine : coachingRunningLine(holdRunRef.current),
    });
  };
  const checkHold = async () => {
    if (!hold) return;
    const { busy: wasBusy, line } = hold;
    settleHold(await readBack(), wasBusy, line);
  };
  const generate = async () => {
    if (busyRef.current || hold) return;
    busyRef.current = true;
    setBusy(true);
    setErr(null);
    holdRunRef.current = startLostRun(REVIEW_ROUTE_MAX_S);
    try {
      let r: Response;
      try {
        r = await fetch("/api/coach/sales-session/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId }),
        });
      } catch {
        // No answer: the coaching may have been written, or may still be. Read it before offering another paid run.
        return settleHold(await readBack(), false, "");
      }
      const d = (await r.json().catch(() => null)) as { review?: Review & { hasSignal?: boolean }; error?: string } | null;
      const busyLine = busyRunSentence(r.status, d);
      if (busyLine) return settleHold("none", true, busyLine);
      if ((r.ok && !d) || answerMayHaveLanded(r.status, d)) {
        holdRunRef.current = markLost(holdRunRef.current, r.status);
        return settleHold(await readBack(), false, "");
      }
      if (!r.ok) throw new Error(d?.error ?? "Couldn't prepare your coaching.");
      if (!d?.review?.hasSignal) throw new Error("There isn't enough of your side of the call to coach from yet.");
      setReview(d.review);
    } catch (e) {
      setErr(errorText(e, "Couldn't prepare your coaching."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const base = score && score !== "failed" ? Math.max(0, Math.min(100, Math.round(score.base))) : 0;
  return (
    <div className="space-y-4">
      {/* Action Mode edits (2026-12-19): the score and the skill bars are replaced by the rubric sections, Delivery open
          ("take red out and replace with", "have delivery opened up"). Kept, collapsed by default, never deleted. */}
      {score === undefined ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : score === "failed" ? (
        <LoadFailedLine onRetry={retry}>Couldn&apos;t load the score.</LoadFailedLine>
      ) : score === null && rubricOff ? (
        <p role="status" className="text-xs text-secondary">
          Not scored. This call was started as one the rubric doesn&apos;t cover, like a first intro, so it earns no points. The coaching below is based on what was said.
        </p>
      ) : score === null ? (
        <p className="text-xs text-secondary">{isOwner ? "Your score appears once the call is scored." : "The score appears once the call is scored."}</p>
      ) : (
        <BaseBySection pitch={{ elements: score.elements ?? [], sectionPoints: score.sectionPoints ?? [], deliveryScaled: score.deliveryScaled }} {...(onSeek ? { onSeek } : {})} defaultOpen="delivery" />
      )}
      {score && score !== "failed" && (
        <Collapsible label="Score and this call's skills">
          <div className="mt-2 space-y-4">
            <div>
              <H>Score</H>
              <p className="text-3xl font-semibold tabular-nums text-primary">
                {base}
                <span className="text-base font-normal text-muted"> / 100</span>
                {score.bonus > 0 && <span className="ml-2 text-sm font-medium text-brand">+{Math.round(score.bonus * 10) / 10} bonus</span>}
              </p>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-base" role="img" aria-label={`Score ${base} out of 100`}>
                <div className={`h-full rounded-full ${base >= 75 ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${base}%` }} />
              </div>
            </div>
            <CallSkills pitch={score} />
          </div>
        </Collapsible>
      )}
      {review === undefined ? (
        <p className="text-xs text-muted">Loading…</p>
      ) : review === "failed" ? (
        <LoadFailedLine onRetry={retry}>Couldn&apos;t load your coaching.</LoadFailedLine>
      ) : !review && !isOwner ? (
        <p className="rounded-lg border border-dashed border-default p-3 text-xs text-secondary">The rep hasn&apos;t prepared their coaching for this call yet.</p>
      ) : !review ? (
        <div className="rounded-lg border border-dashed border-default p-3 text-xs text-secondary">
          <p>What you did well and what to work on next — prepare your coaching from this call.</p>
          {err && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{err}</p>}
          {hold?.phase === "running" && !busy && (
            <StillRunningLine onCheck={checkHold} className="mt-1 text-amber-700 dark:text-amber-300">{hold.line}</StillRunningLine>
          )}
          {hold?.phase === "failed" && !busy && (
            <LoadFailedLine onRetry={checkHold} className="mt-1 text-amber-700 dark:text-amber-300">{hold.line}</LoadFailedLine>
          )}
          <button type="button" onClick={() => void generate()} disabled={busy || hold !== null} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
            Prepare my coaching
          </button>
        </div>
      ) : (
        <>
          <div>
            <H>What you did well</H>
            {review.strengths.length ? (
              <ul className="space-y-2">
                {review.strengths.map((s, i) => (
                  // Action Mode edits (2026-12-15): "add more color green, it's too dull" — the strengths are the green.
                  <li key={i} className="rounded-lg border border-emerald-500/40 border-l-4 border-l-emerald-500 bg-emerald-500/10 p-3">
                    <p className="flex gap-1.5 text-sm font-medium text-primary">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      <span>{s.point}</span>
                    </p>
                    {s.example && <p className="mt-0.5 text-xs italic text-secondary">“{s.example}”</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-secondary">Nothing to call out on this one.</p>
            )}
          </div>
          <div>
            <H>Your next level</H>
            {review.growthAreas.length ? (
              <ul className="space-y-2">
                {review.growthAreas.map((g, i) => (
                  <li key={i} className="rounded-lg border border-default bg-base/40 p-3">
                    <p className="text-sm font-medium text-primary">{g.opportunity}</p>
                    {g.nextStep && <p className="mt-0.5 text-xs text-secondary">Try: {g.nextStep}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-secondary">Nothing to work on from this call.</p>
            )}
          </div>
          {review.closing && <p className="text-sm text-primary">{review.closing}</p>}
          {/* Founder picker 2026-11-24 "Rules + cite 3 studies" (docs/rss/COACHING-WORDING-RESEARCH.md). No Harvard claim:
              no peer-reviewed Harvard study on feedback wording was found. */}
          <p className="text-[11px] text-muted">
            Written the way research on feedback says helps people improve:{" "}
            <a href="https://doi.org/10.1037/0033-2909.119.2.254" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Kluger &amp; DeNisi 1996</a>,{" "}
            <a href="https://doi.org/10.1037/0022-3514.75.1.33" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Mueller &amp; Dweck 1998</a>,{" "}
            <a href="https://doi.org/10.1037/a0033906" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">Yeager et al. 2014</a>.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * This call's Talk / listen, Rate of speech, Tone, Questions and Objection handling, each out of 100 (Action Mode edits
 * 2026-12-15: moved here from Today's Yesterday's Metrics, "on top of what you did well"). Counted from the call's own
 * graded rubric items, never written by a model. Green at 75 and up, amber from 50, red below.
 */
function CallSkills({ pitch }: { pitch: { elements?: Array<{ elementId: string; grade: string; points: number | null; maxPoints: number | null }> } | null }) {
  const skills = callSkillScores(pitch?.elements ?? []);
  const any = skills.some((k) => k.score !== null);
  return (
    <section aria-label="This call's skills">
      <H>This call&apos;s skills</H>
      {!any && <p className="mb-2 text-xs text-secondary">{pitch ? "This call's scorecard didn't grade these." : "These fill in once the call is scored."}</p>}
      <ul className="space-y-2.5">
        {skills.map((k) => (
          <li key={k.key}>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-primary">{k.label}</span>
              <span className={`tabular-nums font-semibold ${k.score !== null && k.score >= 75 ? "text-emerald-700 dark:text-emerald-300" : "text-primary"}`}>
                {k.score === null ? <span className="font-normal text-muted">—</span> : <>{k.score}<span className="font-normal text-muted">/100</span></>}
              </span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-base" role="meter" aria-label={`${k.label} out of 100`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={k.score ?? undefined}>
              {k.score !== null && (
                <div className={`h-full rounded-full ${k.score >= 75 ? "bg-emerald-500" : k.score >= 50 ? "bg-ember-400" : "bg-rose-500"}`} style={{ width: `${Math.max(2, k.score)}%` }} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Next Meeting ───────────────────────────────────────────────────────────────────────────── */

function NextMeeting({ sessionId, b, prep, onChanged }: { sessionId: string; b: BriefRes; prep: Prep; onChanged: () => void }) {
  // §3.3 — ASK FIRST. Before the coach's agenda appears, the rep says what THEY want to cover next time; their items
  // lead the checklist and the coach's plan follows as a second opinion (the follow-through outcome's rule, applied to
  // the next meeting). Skipping is allowed — asking is not optional. A reviewed checklist has already been through it.
  const [own, setOwn] = useState<string[] | null>(null);
  const [draft, setDraft] = useState("");
  if (!b.brief) return <NoBrief prep={prep} reason={b.reason} />;
  if (!b.review && own === null && b.isOwner) {
    const who = b.prospect?.name ?? b.label ?? "this prospect";
    return (
      <div className="space-y-3">
        <NextCallDate b={b} onChanged={onChanged} sessionId={sessionId} />
        <div className="rounded-lg border border-default bg-base/40 p-3">
          <label htmlFor="own-plan" className="text-sm font-semibold text-primary">
            What do you want to cover with {who} next time?
          </label>
          <p className="mt-0.5 text-xs text-secondary">Your plan first — one item per line. The coach&apos;s suggestions come after.</p>
          <textarea
            id="own-plan"
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            rows={3}
            placeholder={"Confirm the March go-live\nBring the pricing options"}
            className="mt-2 w-full rounded-lg border border-default bg-base p-2 text-sm text-primary"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => setOwn(draft.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8))}
              className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
            >
              Add my plan, then show the coach&apos;s
            </button>
            <button type="button" onClick={() => setOwn([])} className="rounded-lg border border-default px-3 py-1.5 text-xs text-secondary hover:text-primary">
              Skip to the coach&apos;s suggestions
            </button>
          </div>
        </div>
      </div>
    );
  }
  const nm = b.brief.nextMeeting;
  return (
    <div className="space-y-4">
      <NextCallDate b={b} onChanged={onChanged} sessionId={sessionId} />
      {own && own.length > 0 && (
        <div>
          <H>Your plan</H>
          <ul className="space-y-1 text-sm text-primary">
            {own.map((t, i) => (
              <li key={i} className="flex gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <H>{own && own.length > 0 ? "The coach's agenda" : "Agenda"}</H>
        {nm.agenda.length ? (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-primary">
            {nm.agenda.map((a, i) => (
              <li key={i}>{a.text}</li>
            ))}
          </ol>
        ) : (
          <p className="text-xs text-secondary">No agenda suggested from this call.</p>
        )}
      </div>
      <div>
        <H>Bring up again</H>
        {nm.bringUp.length ? (
          <ul className="space-y-1 text-sm text-primary">
            {nm.bringUp.map((k, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                {k.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-secondary">Nothing left open from this call.</p>
        )}
      </div>
      {b.isOwner || b.review ? (
        <Checklist sessionId={sessionId} b={b} onChanged={onChanged} own={own ?? []} />
      ) : (
        <div>
          <H>Suggested checklist</H>
          <ul className="space-y-1 text-sm text-primary">
            {b.brief.nextMeeting.checklist.map((c, i) => (
              <li key={i}>
                {c.text}
                {c.due && <span className="ml-1 text-[11px] text-muted">due {c.due}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">Waiting for the rep to review it — their plan comes first.</p>
        </div>
      )}
    </div>
  );
}

function NextCallDate({ b, onChanged, sessionId }: { b: BriefRes; onChanged: () => void; sessionId: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!b.prospect) {
    return <p className="rounded-lg border border-dashed border-default px-3 py-2 text-xs text-secondary">Add this call to your pipeline (Highlights) to set the next call date and keep its to-dos together.</p>;
  }
  const set = async (date: string) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/prospects/${b.prospect!.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set", kind: "next_call", value: date || null }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "Couldn't save the date.");
      }
      onChanged();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the date."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-secondary">
      <CalendarClock className="h-3.5 w-3.5" aria-hidden />
      Next call with {b.prospect.name ?? "this prospect"}
      <input
        type="date"
        defaultValue={b.prospect.nextCallDate ?? ""}
        disabled={busy}
        onChange={(e) => void set(e.currentTarget.value)}
        className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
      />
      {b.prospect.nextCallDate && (
        <button
          type="button"
          onClick={() =>
            downloadIcs(`call-${b.prospect!.name ?? "prospect"}`, [
              {
                uid: `${b.prospect!.id}-next-call-${b.prospect!.nextCallDate}`,
                date: b.prospect!.nextCallDate!,
                title: `Call ${b.prospect!.name ?? "prospect"}`,
                description: b.brief?.nextMeeting.agenda.length ? `Agenda: ${b.brief.nextMeeting.agenda.map((a) => a.text).join("; ")}` : undefined,
                url: `${window.location.origin}/dashboard/remote-sales/calls/${sessionId}`,
              },
            ])
          }
          className="text-[11px] text-secondary underline-offset-2 hover:text-primary hover:underline"
        >
          Add to calendar
        </button>
      )}
      {err && <span role="alert" className="w-full text-amber-700 dark:text-amber-300">{err}</span>}
    </label>
  );
}

function Checklist({ sessionId, b, onChanged, own }: { sessionId: string; b: BriefRes; onChanged: () => void; own: string[] }) {
  const brief = b.brief!;
  // The rep's own items lead; the coach's suggestions follow. All editable, all untickable, saved only on review.
  const [items, setItems] = useState(() => [
    ...own.map((text) => ({ text, due: null as string | null, keep: true })),
    ...brief.nextMeeting.checklist.map((c) => ({ ...c, keep: true })),
  ]);
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (b.review) {
    return (
      <div>
        <H>Checklist · reviewed</H>
        <ul className="space-y-1 text-sm text-primary">
          {b.review.kept.map((k, i) => (
            <li key={i} className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-brand" aria-hidden />
              {k.text}
              {k.due && <span className="text-[11px] text-muted">due {k.due}</span>}
              {!k.task_id && <span className="text-[11px] text-amber-700 dark:text-amber-300">not added to Tasks</span>}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[11px] text-muted">
          {b.review.kept.some((k) => k.due) && (
            <button
              type="button"
              onClick={() =>
                downloadIcs(
                  "next-meeting-checklist",
                  b.review!.kept
                    .filter((k) => k.due)
                    .map((k, i) => ({ uid: `${b.brief!.id}-item-${i}`, date: k.due!, title: k.text, url: `${window.location.origin}/dashboard/remote-sales/calls/${sessionId}` })),
                )
              }
              className="mr-1 underline"
            >
              Add the dated ones to my calendar.
            </button>
          )}
          {b.prospect ? (
            <>
              Each item is a to-do on{" "}
              <Link href={`/dashboard/remote-sales/pipeline?p=${b.prospect.id}`} className="underline">
                {b.prospect.name ?? "this prospect"}
              </Link>{" "}
              in your pipeline, with its due date.
            </>
          ) : (
            "Each item is saved as a task with its due date."
          )}
        </p>
      </div>
    );
  }
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/brief/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ briefId: brief.id, items: items.filter((i) => i.keep && i.text.trim()).map((i) => ({ text: i.text.trim(), due: i.due || null })) }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; failed?: number; kept?: unknown[] };
      if (!r.ok) {
        // Already reviewed (409), or to-dos added but the review row failed (500 with `kept`): reload rather than invite
        // a re-save (review 2026-12-21: the 500 left Save enabled).
        if (r.status === 409 || (r.status === 500 && Array.isArray(d.kept))) onChanged();
        throw new Error(d.error ?? "Couldn't save the checklist.");
      }
      if (d.failed) setErr(`${d.failed} item${d.failed === 1 ? "" : "s"} couldn't be added to Tasks.`);
      onChanged();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the checklist."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <H>Checklist — review before it&apos;s saved</H>
      {!b.prospect && (
        <p className="mb-2 text-[11px] text-secondary">Tip: add this call to your pipeline first (Highlights), so the checklist becomes that prospect&apos;s to-dos.</p>
      )}
      {items.length === 0 && <p className="mb-2 text-xs text-secondary">Nothing was suggested from this call — add your own below.</p>}
      <ul className="space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <input
              type="checkbox"
              checked={it.keep}
              onChange={(e) => {
                const keep = e.currentTarget.checked;
                setItems((p) => p.map((x, j) => (j === i ? { ...x, keep } : x)));
              }}
              aria-label={`Keep: ${it.text}`}
              className="accent-brand"
            />
            <input aria-label={`Edit: ${it.text}`}
              value={it.text}
              onChange={(e) => {
                const text = e.currentTarget.value;
                setItems((p) => p.map((x, j) => (j === i ? { ...x, text } : x)));
              }}
              className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary"
            />
            <input
              type="date"
              value={it.due ?? ""}
              onChange={(e) => {
                const due = e.currentTarget.value || null;
                setItems((p) => p.map((x, j) => (j === i ? { ...x, due } : x)));
              }}
              aria-label="Due date"
              className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
            />
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-2">
        <input aria-label="Add your own item"
          value={adding}
          onChange={(e) => setAdding(e.currentTarget.value)}
          placeholder="Add your own item"
          className="min-w-0 flex-1 rounded-lg border border-default bg-base px-2 py-1 text-sm text-primary"
        />
        <button
          type="button"
          disabled={!adding.trim()}
          onClick={() => {
            setItems((p) => [...p, { text: adding.trim(), due: null, keep: true }]);
            setAdding("");
          }}
          className="rounded-lg border border-default px-2 py-1 text-xs text-primary disabled:opacity-50"
        >
          Add
        </button>
      </div>
      <button
        type="button"
        onClick={() => void save()}
        disabled={busy || !items.some((i) => i.keep && i.text.trim())}
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
        Save checklist to Tasks
      </button>
      {err && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
