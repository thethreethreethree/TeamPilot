"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Processing stage chips for a phone/video session (RSS Phase 1, Gong F6.6; docs/rss/docs/06-UI-SPEC.md):
 * Uploading → Transcribing → Analyzing → Scoring → Ready. The current stage is filled, the rest outlined; a
 * failure is one bordered chip carrying the reason in words ("No speech heard"). Never colour alone: the
 * current chip also reads "now", and the failure chip says what happened.
 *
 * Renders, never derives: the stage comes from GET /api/coach/sales-session/:id/stage (remoteStage). Polls
 * every 10 s until the session reaches an end state, then stops. A door session or a meeting answers
 * `remote: false` and nothing is shown.
 */
type Wire =
  | { remote: false }
  | {
      remote: true;
      state: string;
      failure: { code: string; label: string } | null;
      /** A call started as one the rubric does not cover: finished once coached, never scored. */
      notRubric?: boolean;
      /** With notRubric: its coaching is stored. False: transcribed, and coached when someone opens it. */
      coached?: boolean;
      chips: { state: string; label: string }[];
    };

const END_STATES = new Set(["scored", "failed", "not_scored", "live"]);
/** A no-rubric call is finished but its coaching may still be being written: checked every 20 s up to this many
 *  times (10 minutes), so the chip turns to "Coached" and a listening page reloads when it lands. */
const COACHING_CHECKS = 30;
/** Asks refused as too many at once are tried again this many times. */
const BUSY_RETRIES = 5;

/** `hideWhenReady` (Macro Mode): shown only while the call is still processing or has failed — an explanation for empty
 *  tabs, never a fixture on a finished call. */
/** `onChange` (pre-Zoom review 2026-12-01): told when the stage moves (never on the first read), so a page opened during
 *  the call or while it processes can reload when it lands. With a listener the chips keep checking through "live"
 *  too, every 15 s, so a manager watching a live call sees it end. */
export function StageChips({ sessionId, hideWhenReady = false, onChange }: { sessionId: string; hideWhenReady?: boolean; onChange?: (state: string) => void }) {
  const [wire, setWire] = useState<Wire | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const listening = !!onChange;

  useEffect(() => {
    let live = true;
    let prev: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let coachingChecks = 0;
    let busyRetries = 0;
    const tick = async () => {
      try {
        const r = await fetch(`/api/coach/sales-session/${encodeURIComponent(sessionId)}/stage`);
        if (!live) return;
        if (!r.ok) {
          // Too many asks at once (a long Recordings list opens one per row against a per-minute limit): ask again
          // after the wait the server names, spread out so the rows don't all return together (review 2026-12-21).
          // A server error is asked again the same way (supervisor 2026-12-21): it left the row blank for good too.
          if ((r.status === 429 || r.status >= 500) && busyRetries < BUSY_RETRIES) {
            busyRetries += 1;
            const wait = Math.min(60, Math.max(1, Number(r.headers.get("Retry-After")) || 15));
            timer = setTimeout(() => void tick(), (wait + Math.random() * 10) * 1000);
          }
          return; // a refusal (401/403/404) shows nothing rather than a wrong stage
        }
        // A good read starts the count again, so a page that keeps checking isn't cut off by busy answers long ago.
        busyRetries = 0;
        const w = (await r.json()) as Wire;
        if (w.remote) {
          // A no-rubric call's coaching landing is a change too (supervisor 2026-12-20), so the page reloads for it.
          const key = w.notRubric ? `${w.state}:${w.coached ? "coached" : "pending"}` : w.state;
          if (prev !== null && prev !== key) onChangeRef.current?.(w.state);
          prev = key;
        }
        setWire(w);
        if (w.remote && w.notRubric && !w.coached && w.state === "not_scored") {
          if (coachingChecks < COACHING_CHECKS) {
            coachingChecks += 1;
            timer = setTimeout(() => void tick(), 20_000);
          }
        } else if (w.remote && !END_STATES.has(w.state)) timer = setTimeout(() => void tick(), 10_000);
        else if (w.remote && w.state === "live" && listening) timer = setTimeout(() => void tick(), 15_000);
      } catch {
        // A dropped connection is asked again like a server error (supervisor 2026-12-21): a call page waiting for a
        // dialed call's recording stopped checking for good after one Wi-Fi drop. Same five-try budget.
        if (live && busyRetries < BUSY_RETRIES) {
          busyRetries += 1;
          timer = setTimeout(() => void tick(), (15 + Math.random() * 10) * 1000);
        }
      }
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId, listening]);

  if (!wire || !wire.remote || wire.state === "live" || (hideWhenReady && wire.state === "scored")) return null;

  if (wire.notRubric && wire.state === "not_scored") {
    if (hideWhenReady) return null; // finished: Macro Mode explains the missing score in its own tab
    return (
      <p role="status" className="inline-flex items-center gap-1.5 rounded-full border border-default px-3 py-1 text-[11px] font-semibold text-secondary">
        {wire.coached
          ? "✓ Coached, not scored: this call was started as one the rubric doesn’t cover"
          : "✓ Not scored: this call was started as one the rubric doesn’t cover. Coaching on what was said is being prepared."}
      </p>
    );
  }

  if (wire.failure) {
    return (
      <p
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-red-500/60 px-3 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400"
      >
        {wire.state === "not_scored" ? "Not scored" : "Stopped"}: {wire.failure.label}
      </p>
    );
  }

  const current = wire.chips.findIndex((c) => c.state === wire.state);
  return (
    <ol className="flex flex-wrap items-center gap-1.5" aria-label="Processing">
      {wire.chips.map((c, i) => {
        const isNow = i === current;
        const done = current >= 0 && i < current;
        return (
          <li
            key={c.state}
            aria-current={isNow ? "step" : undefined}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              isNow ? "bg-ember-400 text-ink-950" : done ? "border border-default text-secondary" : "border border-default text-muted"
            }`}
          >
            {done ? "✓ " : ""}
            {c.label}
            {isNow && wire.state !== "scored" ? " · now" : ""}
          </li>
        );
      })}
    </ol>
  );
}
