"use client";

import { useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { busyRunSentence, comesBackSentence, holdForHolder, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { CalendarCheck, Loader2 } from "lucide-react";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import { useRemoteConfined } from "@/components/remote-sales/RemoteConfined";
import { namingSignedOut } from "@/lib/http/signedOut";

/**
 * Follow-through on a finished phone/video call (RSS Phase 6, Gong F26.4 + F25.11).
 *
 *   · Callbacks the customer asked for, each with the line it came from (tap the time to hear it) and
 *     "Add to Tasks" — a person confirms every to-do; the AI never creates one by itself (§3.3).
 *   · The AI's read of how the call ended appears ONLY after the rep records their own outcome (the route
 *     enforces it), as a second opinion beside theirs — agreement or not, in words.
 * Before 0281, or for an older call never read, the panel says so and offers to read it now.
 */
type Cb = { what: string; due: string | null; quote: string; seq: number; atMs: number | null; taskId: string | null };
type Read = { id: string; repOutcome: string | null; suggested: { outcome: string; why: string | null; seq: number | null } | "after-yours" | null; callbacks: Cb[] };
type Wire = { available: false; reason: string } | { available: true; remote: boolean; read: Read | null };

const OUTCOME: Record<string, string> = { sold: "Sold", follow_up: "Follow-up", no_sale: "No sale", undecided: "Undecided" };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
// POST /api/coach/remote/:id/follow-through's maxDuration (a test reads the route).
const FOLLOW_THROUGH_MAX_S = 60;
/** The platform stopped the read (504/408): held until the server lets go of it (review round 48). */
export const FOLLOW_THROUGH_STOPPED = stoppedRunLine("The read of this call", "Read this call stays off");
/**
 * The read's run claim is cleared as stale only after the post-call run's window plus the claim margin (followThrough's
 * claimServerRun), so a timeout (504/408), which never released it, is held that long, not this route's minute
 * (review round 48).
 */
function markLostRead(run: LostRun, status: number | null): LostRun {
  const lost = markLost(run, status);
  return lost.timedOut ? markLost(holdForHolder(run, SESSION_RUN_HOLDER_MAX_S), status) : lost;
}
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

export function FollowThroughPanel({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  // Tasks are the hub's, outside a Remote-Sales-only account (0586): "In Tasks" led to a page it can never open
  // (supervisor 2026-12-24). The callbacks stay listed here; adding them to Tasks is not offered.
  const confined = useRemoteConfined();
  // A create runs once: a double-click no longer makes two (2026-12-15).
  const latch = useBusyLatch();
  const [wire, setWire] = useState<Wire | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A failed read (5xx / network) is said, not hidden: a vanished panel reads as "no callbacks on this call"
  // (review 2026-12-14). 401/404 stay silent — those are the page's own states, already shown elsewhere.
  const [readFailed, setReadFailed] = useState(false);
  // Try again asks once more (2026-12-24 sweep: the line said to reload).
  const [attempt, setAttempt] = useState(0);
  const url = `/api/coach/remote/${encodeURIComponent(sessionId)}/follow-through`;
  // A read whose answer was lost, or that another run is already doing (sweep 2026-12-26). The read is saved, so the
  // panel reads it back before offering another paid read: "running" holds Read this call (a read-only Check again) until
  // the route has had time to finish, "failed" holds it behind Try again, "none" says it may be read again.
  const [lost, setLost] = useState<{ run: LostRun; busy: boolean; phase: "running" | "failed" | "none" } | null>(null);
  // The hold is kept in this tab per call (review round 49), so a reload inside it keeps Read this call off with its
  // line instead of pressing into the server's claim. The read is judged by whether a saved read shows, so a kept hold
  // is judged the same after a reload.
  const putLost = (next: { run: LostRun; busy: boolean; phase: "running" | "failed" | "none" } | null) => {
    setLost(next);
    // unsaved-result: none (the follow-through read is saved on the call and read back)
    keepRun("follow-through", sessionId, next && next.phase !== "none" ? next.run : null, next?.busy === true);
  };
  const lostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (lostTimer.current) clearTimeout(lostTimer.current);
    };
  }, []);
  const checkLost = async (run: LostRun, busy: boolean): Promise<void> => {
    if (lostTimer.current) {
      clearTimeout(lostTimer.current);
      lostTimer.current = null;
    }
    let w: Wire | null = null;
    try {
      const r = await fetch(url);
      if (r.ok) w = (await r.json().catch(() => null)) as Wire | null;
    } catch {
      w = null;
    }
    if (!mounted.current) return;
    if (!w || typeof w.available !== "boolean") return putLost({ run, busy, phase: "failed" });
    if (!w.available || !w.remote || w.read) {
      putLost(null);
      setWire(w);
      return;
    }
    if (lostVerdict("none", run) === "running") {
      putLost({ run, busy, phase: "running" });
      lostTimer.current = setTimeout(() => void checkLost(run, busy), lostRunEndsAt(run) - Date.now() + 250);
      return;
    }
    putLost({ run, busy, phase: "none" });
  };

  // A hold kept from before a reload comes back running, and is checked when its time is up.
  useEffect(() => {
    const kept = readHold("follow-through", sessionId);
    if (!kept) return;
    const run = runOfHold(kept);
    setLost({ run, busy: kept.busy === true, phase: "running" });
    lostTimer.current = setTimeout(() => void checkLost(run, kept.busy === true), lostRunEndsAt(run) - Date.now() + 250);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per call: checkLost reads the url, which follows sessionId
  }, [sessionId]);

  useEffect(() => {
    let live = true;
    fetch(url)
      .then(async (r) => {
        if (r.status >= 500) throw new Error(String(r.status));
        return r.ok ? ((await r.json()) as Wire) : null;
      })
      .then((w) => live && w && setWire(w))
      .catch(() => live && setReadFailed(true));
    return () => {
      live = false;
    };
  }, [url, attempt]);

  if (!wire)
    return readFailed ? (
      <LoadFailedLine
        onRetry={() => {
          setReadFailed(false);
          setAttempt((n) => n + 1);
        }}
        className="text-xs text-muted">
        Couldn&apos;t load this call&apos;s follow-through.
      </LoadFailedLine>
    ) : null;
  if (!wire.available) return <p className="text-xs text-muted">{wire.reason}</p>;
  if (!wire.remote) return null;

  const readNow = async () => {
    if (busy || lost?.phase === "running" || lost?.phase === "failed") return;
    setBusy(true);
    setErr(null);
    putLost(null);
    const run = startLostRun(FOLLOW_THROUGH_MAX_S);
    try {
      let r: Response | null = null;
      try {
        r = await fetch(url, { method: "POST" });
      } catch {
        r = null;
      }
      const raw = r ? await r.json().catch(() => null) : null;
      // No answer, a gateway's page with no sentence, or another run already reading this call: the read may still be
      // going and is saved when it ends, so it is read back before Read this call is offered again (no second payment).
      const isBusy = r ? busyRunSentence(r.status, raw) !== null : false;
      if (!r || isBusy || answerMayHaveLanded(r.status, raw)) {
        // A busy claim may be the server's own post-call run's, which lasts its own window (review round 48).
        await checkLost(isBusy ? holdForHolder(run, SESSION_RUN_HOLDER_MAX_S) : markLostRead(run, r?.status ?? null), isBusy);
        return;
      }
      const j = namingSignedOut(r.status, raw) as (Wire & { error?: string }) | null;
      if (!r.ok) setErr(typeof j?.error === "string" ? j.error : "Couldn't read the call.");
      // Read, but the answer was cut off on the way back: the saved read is fetched again rather than shown broken.
      else if (!j || typeof j.available !== "boolean") setAttempt((n) => n + 1);
      else setWire(j);
    } finally {
      setBusy(false);
    }
  };
  const addTask = async (index: number) => {
    if (!wire.read) return;
    setErr(null);
    const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/callbacks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ followThroughId: wire.read.id, index }),
    }).catch(() => null);
    const j = r ? ((namingSignedOut(r.status, await r.json().catch(() => ({})))) as { taskId?: string; error?: string }) : {};
    if (!r?.ok || !j.taskId) {
      setErr(j.error ?? "Couldn't create the task.");
      // Made but not linked (review 2026-12-21): the row shows its task rather than offering Add again.
      if (!j.taskId) return;
    }
    const callbacks = wire.read.callbacks.map((c, i) => (i === index ? { ...c, taskId: j.taskId! } : c));
    setWire({ ...wire, read: { ...wire.read, callbacks } });
  };

  const read = wire.read;
  return (
    <section className="rounded-2xl border border-default bg-base p-4 space-y-3" aria-label="Follow-through">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <CalendarCheck className="h-4 w-4 text-brand" aria-hidden /> Follow-through
      </h2>
      {!read ? (
        <div className="text-xs text-muted space-y-2">
          <p>This call hasn&apos;t been read for callbacks yet.</p>
          <button type="button" disabled={busy || lost?.phase === "running" || lost?.phase === "failed"} onClick={readNow} className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-secondary hover:text-primary disabled:opacity-60">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} Read this call
          </button>
          {lost?.phase === "running" && (
            <StillRunningLine onCheck={() => checkLost(lost.run, lost.busy)}>
              {lost.busy
                ? "This call is already being read, so Read this call stays off until that read has had time to finish, and it is not paid for twice."
                : lost.run.timedOut
                  ? `${FOLLOW_THROUGH_STOPPED} ${comesBackSentence(lostRunEndsAt(lost.run))}`
                  : "The server did not answer, so the call may still be being read. Read this call stays off until that read has had time to finish, and it is not paid for twice."}
            </StillRunningLine>
          )}
          {lost?.phase === "failed" && (
            <LoadFailedLine onRetry={() => checkLost(lost.run, lost.busy)} className="text-xs text-muted">
              The server did not answer, and the follow-through could not be read again to check. Read this call waits until
              Try again reads it, so it is not paid for twice.
            </LoadFailedLine>
          )}
          {lost?.phase === "none" && (
            <p role="alert">That read has had time to finish and the follow-through still shows none, so you can read this call again.</p>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide text-muted">Callbacks said on the call</p>
            {read.callbacks.length === 0 ? (
              <p className="text-xs text-muted">No callback or promised follow-up was said on this call.</p>
            ) : (
              <ul className="space-y-1.5">
                {read.callbacks.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-primary">
                        {c.what}
                        <span className="ml-1 font-normal text-muted">{c.due ? `· ${day(c.due)}` : "· no day said"}</span>
                      </p>
                      <p className="text-muted">
                        {c.atMs !== null && onSeek ? (
                          <button type="button" onClick={() => onSeek(c.atMs! / 1000)} className="mr-1 tabular-nums text-brand hover:underline">{mmss(c.atMs)}</button>
                        ) : null}
                        “{c.quote}”
                      </p>
                    </div>
                    {confined ? null : c.taskId ? (
                      <a href={`/dashboard/operations/${c.taskId}`} className="text-brand hover:underline">In Tasks</a>
                    ) : (
                      <button type="button" onClick={() => void latch.run(async () => addTask(i))} disabled={latch.busy} className="rounded-lg border border-default px-2 py-1 text-secondary hover:text-primary disabled:opacity-50">
                        Add to Tasks
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-default pt-2 text-xs">
            <p className="text-[11px] uppercase tracking-wide text-muted">How it ended — the AI&apos;s read</p>
            {read.suggested === "after-yours" ? (
              <p className="text-muted">Record your own outcome first; then you&apos;ll see the AI&apos;s read beside it.</p>
            ) : read.suggested === null ? (
              <p className="text-muted">The AI couldn&apos;t tell from the transcript how this call ended.</p>
            ) : (
              <p className="text-secondary">
                <span className="font-semibold text-primary">{OUTCOME[read.suggested.outcome] ?? read.suggested.outcome}</span>
                {read.repOutcome && (
                  <span className="text-muted">
                    {" "}
                    — {read.repOutcome === read.suggested.outcome ? "the same as yours" : `yours: ${OUTCOME[read.repOutcome] ?? read.repOutcome}. Yours stands; this is a second opinion`}
                  </span>
                )}
                {read.suggested.why ? <span className="block text-muted">{read.suggested.why}</span> : null}
              </p>
            )}
          </div>
        </>
      )}
      {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
    </section>
  );
}
