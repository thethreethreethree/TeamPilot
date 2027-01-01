"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMeetingCoaching } from "@/lib/coach/v5/useMeetingCoaching";
import { MeetingTrendTile } from "@/components/sales-coach/MeetingTrendTile";
import { MeetingHistoryList } from "@/components/sales-coach/MeetingHistoryList";
import { sendJson } from "@/lib/http/fetchJson";
import { holdForRecording } from "@/lib/recordingHold";

/**
 * MeetingCoachingPanel — the facilitator's surface for a live Meeting/Huddle Coach session (Team-Sync).
 * Setup (pick kind + where + title → create the session) → live coaching (transcript, the current cue, coach
 * controls). Mirrors the Sales LiveCoachingPanel's shape (earpiece-gated Start, prominent cue, Stop) but leaner.
 * The UX here is the agent's default (founder can refine it — §1.5.4); the coaching substance is the meeting
 * brain behind /api/coach/meeting-session/[id]/cue. Colors use the app's theme tokens (text-primary/secondary/
 * muted, bg-surface, border-default) so the panel is legible in both light and dark, not hard-coded zinc.
 */
type Kind = "meeting" | "huddle";
type Ctx = "in_person" | "video";

/**
 * Honest post-meeting recording copy (audit M4). Pure so it's gate-testable: NEVER promise a review when the
 * recording didn't save. null = still uploading (honest optimism); true = durable; false = nothing saved.
 */
export function meetingEndedRecordingCopy(recordingSaved: boolean | null): { tone: "warn" | "info"; text: string } {
  if (recordingSaved === false) {
    return {
      tone: "warn",
      text: "We couldn't confirm this meeting's recording saved, so its review may be unavailable. If you can, keep this tab open a moment — the recording keeps trying to upload.",
    };
  }
  if (recordingSaved === true) {
    return {
      tone: "info",
      text: "Your recording is saved. Its review — decisions, action items, and what was left open — is ready.",
    };
  }
  return {
    tone: "info",
    text: "The recording is saving now. Its review — decisions, action items, and what was left open — will be ready in a moment.",
  };
}

export function MeetingCoachingPanel({ initialPrepId }: { initialPrepId?: string } = {}) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>("meeting");
  const [context, setContext] = useState<Ctx>("in_person");
  const [title, setTitle] = useState("");
  const [earpieceOk, setEarpieceOk] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // The just-ended meeting's id, so we can offer a "review it" link before returning to setup (layer-3
  // continuity — the facilitator just ran a meeting; let them review it, not dead-end at a blank form).
  const [endedSessionId, setEndedSessionId] = useState<string | null>(null);
  // The prep this page was opened with, used for ONE meeting (review 2026-12-21): "Start another" kept it and the
  // relink moved it off the meeting just run, so that meeting's review lost its agenda.
  const [prepId, setPrepId] = useState<string | undefined>(initialPrepId);
  // The prep didn't attach (used already, or not this person's): say so rather than "Your prep is loaded".
  const [prepNotLinked, setPrepNotLinked] = useState(false);
  // Bumped after a start that got no answer: the meetings list below mounts again and reads again, so the "check before
  // starting again" line has something to check (supervisor B2: nothing re-read it, and the person started it twice).
  const [historyKey, setHistoryKey] = useState(0);

  const coach = useMeetingCoaching(sessionId ?? "", kind);

  // Start the live capture ONCE, after sessionId is set — so the hook's start() closure carries the real
  // session id (starting it inline in startSession would capture the pre-create null id).
  const startedRef = useRef(false);
  // Did this session ever reach LIVE (actually capture)? Distinguishes "a real meeting ended" from "capture never
  // began" (mic denied / connect error / immediate stop) — so we don't offer a review + a false "recording saved"
  // for a session that recorded nothing (audit H1: that led to a Review link 409-looping forever).
  const wasLiveRef = useRef(false);
  useEffect(() => {
    if (!sessionId || startedRef.current) return;
    startedRef.current = true;
    void coach.start();
    // coach is a fresh object each render; gate on sessionId + the once-latch above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
  useEffect(() => {
    if (coach.status === "live") wasLiveRef.current = true;
  }, [coach.status]);
  // Cross-exam round 66: the meeting's recorder runs from start to Stop (through a reconnect, and after a dropped
  // transcription that says "Tap Stop"), so the page's recording hold is taken for all of it and the automatic update
  // never reloads the page mid-meeting (recordingHold.ts). Supervisor round 67: held while connecting, live, or while
  // the recorder still runs; a failed start that tore the recorder down holds nothing.
  const meetingRecording = coach.status === "connecting" || coach.status === "live" || coach.recorderRunning === true;
  useEffect(() => {
    if (!meetingRecording) return;
    const release = holdForRecording();
    // Quietly: Stop is followed by the recording's save, which an immediate reload would cut off (as the door recorder).
    return () => release({ announce: false });
  }, [meetingRecording]);

  // End the session and return to setup — so a mic-permission failure (or a finished meeting) is never a
  // dead-end: the facilitator can start over or begin another meeting. Resets the once-latch so the next
  // created session starts cleanly.
  function endSession() {
    const didRecord = wasLiveRef.current;
    coach.stop();
    startedRef.current = false;
    wasLiveRef.current = false;
    // Only offer the review + stamp ended_at when the session ACTUALLY recorded. A session that never went live
    // (mic denied / error / instant stop) has no audio → offering a review dead-ends on a 409 that never resolves
    // and the "recording saved" copy would be a lie (audit H1). Those return straight to setup.
    if (sessionId && didRecord) {
      setEndedSessionId(sessionId); // remember it so we can offer the review
      // Mark the session ended server-side so ended_at ≈ now (not +6h from the auto-close cron, which would give
      // a wildly wrong meeting duration). Fire-and-forget — the UI shouldn't block on it.
      void fetch(`/api/coach/meeting-session/${sessionId}/end`, { method: "POST" }).catch(() => {});
    }
    setSessionId(null);
    setTitle("");
  }

  async function startSession() {
    setCreating(true);
    setCreateError(null);
    try {
      const res = await sendJson("/api/coach/meeting-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Carry the Prep-up link so the session binds to its agenda (the coach loads goal + topics + docs).
        body: JSON.stringify({ kind, context, title: title.trim(), ...(prepId ? { prepId } : {}) }),
      });
      const data = res.j as { session?: { id: string }; error?: string; prepLinked?: boolean };
      if (!res.ok || !data.session) {
        // No answer: the meeting session may exist already (sendJson's words say to check before starting again).
        if (res.unknown) setHistoryKey((n) => n + 1);
        setCreateError(data.error ?? "Couldn't start the session.");
        return;
      }
      setPrepNotLinked(!!prepId && data.prepLinked === false);
      // Setting the id triggers the start effect above (which carries the real id into the hook).
      setSessionId(data.session.id);
    } catch {
      setCreateError("Couldn't start the session.");
    } finally {
      setCreating(false);
    }
  }

  // ── ENDED — offer the review before returning to setup (layer-3 continuity) ─
  if (!sessionId && endedSessionId) {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-4 p-6">
        <div>
          <h1 className="text-xl font-semibold text-primary">Meeting ended</h1>
          {/* Honest recording state (audit M4) — never promise a review over a recording that didn't save. */}
          {(() => {
            const c = meetingEndedRecordingCopy(coach.recordingSaved);
            return <p className={`mt-1 text-sm ${c.tone === "warn" ? "text-amber-500" : "text-secondary"}`}>{c.text}</p>;
          })()}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Not while the recording is still saving (review 2026-12-21): a review opened then was built without the
              last part of the meeting and kept for good. */}
          {coach.recordingSaved === null ? (
            <span aria-disabled="true" className="rounded-lg bg-emerald-600/50 px-4 py-2.5 text-sm font-medium text-white">
              Review this meeting (saving…)
            </span>
          ) : (
            <Link
              href={`/dashboard/meeting-coach/${endedSessionId}/review`}
              className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white"
            >
              Review this meeting
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              setEndedSessionId(null);
              // The prep belonged to the meeting just run; the next one starts without it.
              if (prepId) {
                setPrepId(undefined);
                setPrepNotLinked(false);
                const url = new URL(window.location.href);
                if (url.searchParams.has("prepId")) {
                  url.searchParams.delete("prepId");
                  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
                }
              }
            }}
            className="rounded-lg border border-default px-4 py-2.5 text-sm text-secondary hover:border-strong"
          >
            Start another
          </button>
        </div>
      </div>
    );
  }

  // ── SETUP ────────────────────────────────────────────────────────────────
  if (!sessionId) {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-5 p-6">
        <MeetingTrendTile />
        <div>
          <h1 className="text-xl font-semibold text-primary">Start a coached meeting</h1>
          <p className="mt-1 text-sm text-secondary">
            The coach listens and quietly cues you on facilitation — surfacing drift, undecided items, and
            unassigned actions — in your earpiece. It advises; you run the room.
          </p>
        </div>

        {prepId ? (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
            ✓ Your prep is loaded — the coach will keep this meeting on your goal + must-discuss topics.
          </p>
        ) : (
          <Link
            href="/dashboard/meeting-coach/prep"
            className="rounded-lg border border-ember-400/40 bg-ember-400/[0.06] px-3 py-2.5 text-sm text-primary hover:border-ember-400/70 transition-colors"
          >
            <span className="font-semibold">Prep this meeting first →</span>
            <span className="mt-0.5 block text-xs text-muted">
              Add the goal, must-discuss topics, and documents so the coach keeps you on the agenda.
            </span>
          </Link>
        )}

        <label className="flex flex-col gap-1 text-sm text-secondary">
          What is this?
          <div className="flex gap-2">
            {(["meeting", "huddle"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm capitalize ${
                  kind === k
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-default text-secondary hover:border-strong"
                }`}
              >
                {k}
                <span className="mt-0.5 block text-xs font-normal text-muted">
                  {k === "meeting" ? "decisions + actions" : "fast status + blockers"}
                </span>
              </button>
            ))}
          </div>
        </label>

        <label className="flex flex-col gap-1 text-sm text-secondary">
          Where?
          <div className="flex gap-2">
            {(["in_person", "video"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setContext(c)}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm ${
                  context === c
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-default text-secondary hover:border-strong"
                }`}
              >
                {c === "in_person" ? "In person" : "Video call"}
              </button>
            ))}
          </div>
        </label>

        <label className="flex flex-col gap-1 text-sm text-secondary">
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Weekly product sync"
            maxLength={200}
            className="rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary outline-none focus:border-emerald-500"
          />
        </label>

        <label className="flex items-start gap-2 text-sm text-secondary">
          <input
            type="checkbox"
            checked={earpieceOk}
            onChange={(e) => setEarpieceOk(e.target.checked)}
            className="mt-0.5 accent-ember-400"
          />
          I have an in-ear earpiece in, so cues are private to me and don&apos;t interrupt the room.
        </label>

        {createError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{createError}</p>}

        <button
          type="button"
          disabled={!title.trim() || !earpieceOk || creating}
          onClick={startSession}
          className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-40"
        >
          {creating ? "Starting…" : "Start coaching"}
        </button>

        <MeetingHistoryList key={historyKey} />
      </div>
    );
  }

  // ── LIVE ─────────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold capitalize text-primary">{kind} coach</h1>
          <p className="text-xs text-muted">
            {coach.status === "live"
              ? "Listening"
              : coach.status === "connecting"
                ? "Connecting…"
                : coach.status === "error"
                  ? "Connection issue"
                  : "Idle"}
          </p>
        </div>
        <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-raised" aria-hidden>
          <div
            className="h-full bg-emerald-500 transition-[width] duration-100"
            style={{ width: `${Math.round(coach.micLevel * 100)}%` }}
          />
        </div>
      </div>

      {prepNotLinked && (
        <p role="status" className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
          Your prep didn&apos;t attach to this meeting (it was used for another one), so the coach runs without its agenda.
        </p>
      )}
      {coach.error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">{coach.error}</p>}

      {/* The current cue — the point of the whole surface. */}
      <div className="min-h-[4.5rem] rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
        <p className="text-xs uppercase tracking-wide text-emerald-600 dark:text-emerald-400/70">Coach</p>
        <p className="mt-1 text-sm text-primary">
          {coach.currentCue ?? <span className="text-muted">Quiet unless something needs your attention.</span>}
        </p>
        {coach.cueStatus && <p className="mt-2 text-xs text-muted">{coach.cueStatus}</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={coach.requestCue}
          className="rounded-lg border border-default px-3 py-2 text-sm text-secondary hover:border-strong"
        >
          Coach me now
        </button>
        <button
          type="button"
          onClick={() => coach.setAutoCoach(!coach.autoCoach)}
          className={`rounded-lg border px-3 py-2 text-sm ${
            coach.autoCoach ? "border-emerald-500 text-emerald-700 dark:text-emerald-300" : "border-default text-secondary"
          }`}
        >
          Auto-coach {coach.autoCoach ? "on" : "off"}
        </button>
        <button
          type="button"
          onClick={() => coach.markNearingEnd(true)}
          className="rounded-lg border border-default px-3 py-2 text-sm text-secondary hover:border-strong"
        >
          Wrapping up
        </button>
        <button
          type="button"
          onClick={endSession}
          className="ml-auto rounded-lg bg-surface-raised px-3 py-2 text-sm text-primary hover:opacity-90"
        >
          {coach.status === "error" ? "Back to setup" : "Stop"}
        </button>
      </div>

      {/* Rolling transcript (cue fuel — unlabeled single stream for the in-person MVP). */}
      <div className="max-h-64 overflow-y-auto rounded-lg border border-default bg-surface p-3 text-sm">
        {coach.turns.length === 0 && !coach.partial ? (
          <p className="text-muted">The conversation will appear here as it&apos;s captured.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {coach.turns.map((t, i) => (
              <p key={i} className="text-secondary">
                {t.text}
              </p>
            ))}
            {coach.partial && <p className="text-muted italic">{coach.partial}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
