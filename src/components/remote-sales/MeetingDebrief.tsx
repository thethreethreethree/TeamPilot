"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Maximize2, Minus, NotebookPen, Plus, Target } from "lucide-react";
import type { DebriefFeedback } from "@/lib/coach/remote/debrief";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { RUN_CLAIMS } from "@/lib/http/webRunWindows";
import { keepRun, readHolds, runOfHold, type StoredHold } from "@/lib/http/heldRunStore";

/**
 * Meeting Debrief (Action Mode edits, 2026-12-15): under the call's player, the rep writes how they think the meeting
 * went, presses Enter, and the coach answers from the transcript and what they wrote. The rep's words go first (§3.3).
 * A manager reads the rep's debrief and the feedback; only the rep writes it. Not shown where the route refuses the
 * call (not a phone or video sales call, or not this viewer's to read).
 *
 * Action Mode edits (2026-12-19): a minimize button at the card's top right, minimized on every visit ("as always make
 * it collapse by default"). Minimized, the card is its title and the button; nothing inside is lost.
 */
type Res = { debrief: string | null; feedback: DebriefFeedback | null; isOwner: boolean; error?: string };

/**
 * A send whose answer was lost (sweep 2026-12-26). Each send saves the rep's words and runs a paid AI pass, and the
 * route may still be running, so the debrief is read before Get feedback is offered again: feedback on these words →
 * done; none yet, before the route could have finished → it may still be on its way (Check again); after → probably not
 * through (Get feedback again anyway, which the route answers from the saved debrief without saving it twice). A failed
 * read holds the button behind a Try again that only reads.
 */
/** The debrief route's maxDuration (src/app/api/coach/remote/[id]/debrief/route.ts). */
const DEBRIEF_MAX_S = 60;
/** Whether the debrief route takes a run claim (RUN_CLAIMS, review round 49): a 504 there is held until the claim goes stale. */
const DEBRIEF_CLAIMED = RUN_CLAIMS["POST coach/remote/[id]/debrief"].claimed;
const SEND_LOST_NONE =
  "The server did not answer, and no feedback on this debrief has been saved, so it probably did not go through. Press Get feedback again anyway to send it.";
const SEND_LOST_RUNNING =
  "The server has not answered yet, so your feedback may still be on its way. Use Check again in a minute to read it before sending again, so it is not run twice.";
const SEND_LOST_UNREAD =
  "The server did not answer, so your debrief may have been saved with feedback, and it could not be read. Use Try again to read it before sending again, so it is not run twice.";
/**
 * A send the platform stopped (504/408), or one held behind another press's run (409 `building`), is kept in this tab
 * (review round 50), per call and per words sent, as the route's run claim is (debriefRunKey: the call and the text): a
 * reload inside the hold keeps Get feedback off for those words, with the same line, instead of pressing into its claim.
 */
export const DEBRIEF_HOLD_SCOPE = "meeting-debrief";
const holdScope = (sessionId: string) => `${DEBRIEF_HOLD_SCOPE}:${sessionId}`;
/** The words of a stopped or busy send kept for this call, and its hold, if one is still running. */
function keptSend(sessionId: string): { text: string; hold: StoredHold } | null {
  const found = Object.entries(readHolds(holdScope(sessionId))).find(([, h]) => h.stopped || h.busy);
  return found ? { text: found[0], hold: found[1] } : null;
}

export function MeetingDebrief({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<Res | "hidden" | "failed" | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(true);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  const latch = useBusyLatch();
  // A send whose answer was lost: the words sent, and what the read after it showed (sweep 2026-12-26).
  // `busy`: the route's sentence when the send was answered 409 `building` (another press's run is going; nothing paid).
  // `stoppedAt`: when a run the platform stopped is let go of by the server, for its line (review round 50).
  const [lost, setLost] = useState<null | { text: string; verdict: "none" | "running" | "failed"; busy?: string; stoppedAt?: number }>(null);
  const lostRunRef = useRef<LostRun | null>(null);

  useEffect(() => {
    let live = true;
    setState(null);
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/debrief`, { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 404 || r.status === 400 || r.status === 409) return setState("hidden");
        if (!r.ok) return setState("failed");
        const j = (await r.json()) as Res;
        if (!live) return;
        setState(j);
        // A stopped or busy send held before a reload (review round 50): held again for its words, with the same line,
        // unless its feedback landed.
        const kept = lostRunRef.current ? null : keptSend(sessionId);
        if (!kept) return;
        // unsaved-result: none (the debrief and its feedback are saved and read back)
        if (j.debrief === kept.text && j.feedback) return keepRun(holdScope(sessionId), kept.text, null);
        lostRunRef.current = runOfHold(kept.hold);
        setText(kept.text);
        setLost({ text: kept.text, verdict: "running", ...(kept.hold.stopped ? { stoppedAt: kept.hold.endsAt } : { busy: BUSY_RUN_LINE }) });
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [sessionId, attempt]);

  if (state === "hidden") return null;

  // The debrief read after a lost send: feedback on the words sent is "new" and shows; the words saved without feedback
  // show too, so the rep sees them kept.
  const readLost = async (sent: string): Promise<LostRead> => {
    try {
      const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/debrief`, { cache: "no-store" });
      if (!r.ok) return "failed";
      const j = (await r.json()) as Res;
      if (j.debrief === sent) setState({ debrief: j.debrief, feedback: j.feedback ?? null, isOwner: j.isOwner });
      return j.debrief === sent && j.feedback ? "new" : "none";
    } catch {
      return "failed";
    }
  };
  const settleLost = (sent: string, seen: LostRead, busy?: string) => {
    const v = lostVerdict(seen, lostRunRef.current);
    const run = lostRunRef.current;
    // A run the platform stopped stays claimed on the server until its claim goes stale, and a busy one is another
    // press's run: both are kept across a reload, and said.
    const stopped = (v === "running" || v === "failed") && run?.timedOut === true ? run : null;
    const held = (v === "running" || v === "failed") && (stopped !== null || !!busy) ? run : null;
    keepRun(holdScope(sessionId), sent, held, !!busy && !stopped);
    if (v === "new") {
      setLost(null);
      setErr(null);
      setEditing(false);
      return;
    }
    setLost({ text: sent, verdict: v, ...(busy ? { busy } : {}), ...(stopped ? { stoppedAt: lostRunEndsAt(stopped) } : {}) });
    setErr(v === "none" ? (busy ? BUSY_RUN_NONE : SEND_LOST_NONE) : null);
  };
  const checkLost = async () => {
    if (lost) settleLost(lost.text, await readLost(lost.text), lost.busy);
  };
  const held = !!lost && lost.text === text.trim() && (lost.verdict === "running" || lost.verdict === "failed");

  const send = () =>
    latch.run(async () => {
      if (text.trim().length < 10) {
        setErr("Write a little more about how it went.");
        return;
      }
      if (held) return;
      const sent = text.trim();
      setErr(null);
      setLost(null);
      lostRunRef.current = startLostRun(DEBRIEF_MAX_S);
      try {
        let r: Response;
        try {
          r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/debrief`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: sent }),
          });
        } catch {
          // No answer: the debrief and its paid feedback may have been saved. Read before offering another send.
          settleLost(sent, await readLost(sent));
          return;
        }
        const j = (await r.json().catch(() => ({}))) as Partial<Res> & { error?: string };
        // Another press's run for this call holds the route's claim (fixer 34 follow-up, review round 50): nothing was
        // paid for, and that run saves its feedback. Read it, and hold Get feedback until that run could have finished.
        const busyLine = busyRunSentence(r.status, j);
        if (busyLine) {
          settleLost(sent, await readLost(sent), busyLine);
          return;
        }
        // A 2xx cut off before its debrief, or a gateway page or timeout with no sentence: it may have gone through.
        if ((r.ok && !j.debrief) || (!r.ok && !j.debrief && answerMayHaveLanded(r.status, j))) {
          // A 504 on the debrief route is held until its run claim goes stale (review round 49).
          if (lostRunRef.current) lostRunRef.current = markLost(lostRunRef.current, r.status, DEBRIEF_CLAIMED);
          settleLost(sent, await readLost(sent));
          return;
        }
        // The debrief may be saved even when the feedback isn't (the route says so): keep what the rep wrote on screen.
        if (j.debrief) setState({ debrief: j.debrief, feedback: j.feedback ?? null, isOwner: true });
        if (!r.ok) {
          setErr(j.error ?? "Couldn't get feedback. Try again.");
          return;
        }
        setEditing(false);
      } catch {
        // Only a step after the answer can land here (the fetch has its own catch above).
        setErr("Couldn't get feedback. Try again.");
      }
    });

  const writing = state && state !== "failed" && state.isOwner && (!state.debrief || editing || (!state.feedback && !!err));

  return (
    <section aria-label="Meeting Debrief" className="mt-4 rounded-xl border border-emerald-500/30 bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <NotebookPen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden /> Meeting Debrief
        </h3>
        <button
          type="button"
          onClick={() => setMinimized((m) => !m)}
          aria-expanded={!minimized}
          aria-label={minimized ? "Expand Meeting Debrief" : "Minimize Meeting Debrief"}
          title={minimized ? "Expand" : "Minimize"}
          className="rounded-md p-1 text-muted hover:bg-base hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {minimized ? <Maximize2 className="h-3.5 w-3.5" aria-hidden /> : <Minus className="h-4 w-4" aria-hidden />}
        </button>
      </div>
      {minimized ? null : state === null ? (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading…</p>
      ) : state === "failed" ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="mt-2 text-xs text-secondary">Couldn&apos;t load the debrief.</LoadFailedLine>
      ) : (
        <>
          {writing ? (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-secondary">How did the meeting go? Write it the way you&apos;d say it, then press Enter for your coach&apos;s feedback.</p>
              <textarea
                value={text}
                onChange={(e) => setText(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={4}
                maxLength={4000}
                aria-label="Your debrief"
                placeholder="They liked the price lock but went quiet on the channels. I think I talked too much at the start…"
                className="w-full rounded-lg border border-default bg-base px-3 py-2 text-sm text-primary"
              />
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void send()} disabled={latch.busy || !text.trim() || held} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  {latch.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                  {latch.busy ? "Reading your call…" : lost?.verdict === "none" && lost.text === text.trim() ? "Get feedback again anyway" : "Get feedback"}
                </button>
                <span className="text-[11px] text-muted">Shift + Enter for a new line.</span>
                {editing && !latch.busy && (
                  <button type="button" onClick={() => { setEditing(false); setErr(null); }} className="text-xs text-muted hover:text-primary">Cancel</button>
                )}
              </div>
            </div>
          ) : !state.debrief ? (
            <p className="mt-2 text-xs text-secondary">The rep hasn&apos;t written a debrief for this call yet.</p>
          ) : (
            <div className="mt-2 space-y-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{state.isOwner ? "Your debrief" : "The rep's debrief"}</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-primary">{state.debrief}</p>
              </div>
              {state.feedback ? (
                <Feedback f={state.feedback} />
              ) : (
                !err && <p className="text-xs text-secondary">No feedback on this debrief yet.</p>
              )}
              {state.isOwner && (
                <button type="button" onClick={() => { setText(state.debrief ?? ""); setEditing(true); setErr(null); }} className="inline-flex items-center gap-1 text-xs text-brand hover:underline">
                  <Plus className="h-3.5 w-3.5" aria-hidden /> Write a new debrief
                </button>
              )}
            </div>
          )}
          {err && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{err}</p>}
          {held && !latch.busy && lost.verdict === "failed" && (
            <LoadFailedLine onRetry={checkLost} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{lost.busy ? BUSY_RUN_UNREAD : SEND_LOST_UNREAD}</LoadFailedLine>
          )}
          {held && !latch.busy && lost.verdict === "running" && (
            <StillRunningLine onCheck={checkLost} className="mt-2 text-xs text-amber-700 dark:text-amber-300">{lost.stoppedAt ? stoppedRunLine("Getting feedback", "Get feedback stays off", lost.stoppedAt) : (lost.busy ?? SEND_LOST_RUNNING)}</StillRunningLine>
          )}
        </>
      )}
    </section>
  );
}

function Feedback({ f }: { f: DebriefFeedback }) {
  return (
    <div className="space-y-3" aria-label="Coach feedback">
      {f.agree.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Where you read it right</p>
          <ul className="mt-1 space-y-1.5">
            {f.agree.map((p, i) => (
              <li key={i} className="rounded-lg border border-emerald-500/40 border-l-4 border-l-emerald-500 bg-emerald-500/10 p-2.5">
                <p className="flex gap-1.5 text-sm text-primary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />{p.point}</p>
                {p.quote && <p className="mt-0.5 pl-5 text-xs italic text-secondary">“{p.quote}”</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {f.add.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">What the call adds</p>
          <ul className="mt-1 space-y-1.5">
            {f.add.map((p, i) => (
              <li key={i} className="rounded-lg border border-default bg-base/40 p-2.5">
                <p className="text-sm text-primary">{p.point}</p>
                {p.quote && <p className="mt-0.5 text-xs italic text-secondary">“{p.quote}”</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {f.nextTime && (
        <p className="flex gap-1.5 rounded-lg border border-brand/30 bg-brand/5 p-2.5 text-sm text-primary">
          <Target className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span><span className="font-semibold">Next time: </span>{f.nextTime}</span>
        </p>
      )}
    </div>
  );
}
