"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDialog } from "@/components/ui/useDialog";
import { Collapsible } from "@/components/ui/Collapsible";
import { Loader2, Gauge, AlertTriangle, Info } from "lucide-react";
import { PitchDetail } from "./PitchDetail";
import { LowScoreResources } from "./ElementResources";
import { ScoringRubricSheet } from "./ScoringRubricSheet";
import type { StoredPitch } from "@/lib/coach/pitchScore/readPitchScore";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import type { SalesContext } from "@/lib/coach/sessionContext";
import { REMOTE_RUBRIC_VERSION } from "@/lib/coach/pitchScore/rubricRemote";
import { RUBRIC_VERSION } from "@/lib/coach/pitchScore/rubric";
import { VISIBILITY_BADGE, VISIBILITY_LABEL, type ScoreVisibility } from "@/lib/coach/pitchScore/scoreVisibility";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * The Pitch Score, on the session it came from.
 *
 * Sits BESIDE the existing dissect rather than replacing it — the build guide is explicit that
 * "the letter grade and skill scores stay as they are; the Pitch Score runs beside them."
 *
 * WHAT THIS COMPONENT IS REALLY FOR: making every state of the scoring pipeline legible. The
 * engine has four distinct failure modes and they mean different things to the person looking at
 * the screen — "your recording has no rep speech" is something the rep can fix by recording again,
 * and "the scorer returned nothing" is ours. Collapsing them into one "Something went wrong" would
 * undo the entire reason generatePitchScore returns a discriminated union instead of a zero.
 *
 * So there are five states and no shared error box: idle-unscored, scoring, failed (with the
 * route's own reason), scored, and read-failed. None of them is an empty state that looks like a
 * real answer.
 */

type State =
  | { kind: "loading" }
  | { kind: "unscored" }
  | { kind: "hidden"; visibility: ScoreVisibility }
  | { kind: "scoring" }
  | { kind: "failed"; message: string; retryable: boolean }
  | { kind: "scored"; pitch: StoredPitch };

const ENDPOINT = "/api/coach/sales-session/pitch-score";

export function PitchScorePanel({
  sessionId,
  /** False for a huddle or a meeting — those are not graded against the pitch rubric. */
  scorable = true,
  onSeek,
  channel,
  collapseUnscored = false,
  rubricOff = false,
}: {
  sessionId: string;
  scorable?: boolean;
  /** The rep started this call without the scoring rubric (0565): say so instead of offering a score. */
  rubricOff?: boolean;
  collapseUnscored?: boolean;
  /** The session's channel. A phone/video score carries the D6 caveat (RSS Phase 3): no remote rubric yet. */
  channel?: SalesContext;
  onSeek?: (seconds: number) => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [rubricOpen, setRubricOpen] = useState(false);
  const [disputing, setDisputing] = useState<{ itemId?: string; timestampS?: number } | null>(null);
  const [badge, setBadge] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res.ok) {
        // A failed READ is not an unscored pitch. Showing "Not scored yet" here would invite the
        // rep to spend an LLM call re-scoring a pitch that is already scored and simply unreadable.
        setState({
          kind: "failed",
          message: "Could not load this pitch's score.",
          retryable: true,
        });
        return;
      }
      const body = (await res.json()) as { pitch: StoredPitch | null; visibility?: ScoreVisibility; hidden?: { visibility: ScoreVisibility } };
      setState(body.pitch ? { kind: "scored", pitch: body.pitch } : body.hidden ? { kind: "hidden", visibility: body.hidden.visibility } : { kind: "unscored" });
      // The badge: who sees this score, when its scorecard (the call's channel) isn't on today's rule (0401/0402).
      setBadge(body.visibility ? VISIBILITY_BADGE[body.visibility] ?? null : null);
    } catch {
      setState({ kind: "failed", message: "Could not load this pitch's score.", retryable: true });
    }
  }, [sessionId]);

  useEffect(() => {
    // A call started without the rubric has no score to read.
    if (!rubricOff) void load();
  }, [load, rubricOff]);

  const score = async () => {
    setState({ kind: "scoring" });
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; failure?: string };
      if (!res.ok) {
        setState({
          // The route's own message, not a generic one — it is the only thing that distinguishes
          // "nothing to grade" from "our scorer broke".
          kind: "failed",
          message: body.error ?? "This pitch could not be scored.",
          // no_agent_turns will not change on a retry; the rest might.
          retryable: body.failure !== "no_agent_turns",
        });
        return;
      }
      await load();
    } catch {
      setState({ kind: "failed", message: "This pitch could not be scored.", retryable: true });
    }
  };

  if (scorable && rubricOff) {
    return (
      <section className="rounded-2xl border border-default bg-base p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-primary mb-1.5">
          <Gauge className="w-4 h-4 text-brand" aria-hidden />
          Pitch Score
        </h2>
        <p className="text-xs text-secondary">
          Not scored. This call was started as one the rubric doesn&apos;t cover, like a first intro, so it earns no
          points. The coaching for it is based on what was said: what went well and what to work on.
        </p>
      </section>
    );
  }
  if (!scorable) return null;

  const body = (
    <section className="rounded-2xl border border-default bg-base p-4 sm:p-5">
      <header className="flex items-center justify-between gap-3 mb-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Gauge className="w-4 h-4 text-brand" aria-hidden />
          Pitch Score
        </h2>
        <button
          type="button"
          onClick={() => setRubricOpen(true)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
        >
          <Info className="w-3.5 h-3.5" aria-hidden />
          How points work
        </button>
      </header>

      {state.kind === "loading" && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Loading…
        </p>
      )}

      {state.kind === "unscored" && (
        <div>
          <p className="text-xs text-secondary leading-relaxed">
            This pitch hasn&apos;t been scored yet. Scoring grades every element of the rubric
            against the recording and shows you the moment behind each one.
          </p>
          <button
            type="button"
            onClick={score}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-ember-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-ember-500"
          >
            <Gauge className="w-4 h-4" aria-hidden />
            Score this pitch
          </button>
        </div>
      )}

      {state.kind === "scoring" && (
        <p className="flex items-center gap-2 text-xs text-secondary">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Grading against the rubric — this takes a few seconds.
        </p>
      )}

      {state.kind === "failed" && (
        <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="flex items-start gap-2 text-xs text-primary">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            {/* The route's reason, verbatim. A generic message here is the failure this whole
                pipeline was designed against. */}
            <span>{state.message}</span>
          </p>
          {state.retryable && (
            <button
              type="button"
              onClick={score}
              className="mt-2 text-[11px] font-semibold text-brand hover:underline"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {state.kind === "hidden" && (
        <p className="rounded-xl border border-default bg-surface p-3 text-xs text-secondary">
          This call is scored. Its results are shown to: {VISIBILITY_LABEL[state.visibility] ?? "other people"} (a company
          admin&apos;s setting).
        </p>
      )}

      {state.kind === "scored" && (
        <>
          {badge && (
            <p className="mb-2 inline-flex rounded-full border border-default bg-surface px-2 py-0.5 text-[11px] text-secondary">{badge}</p>
          )}
          {/* D6 (approved 2026-11-22): a phone/video score says which rubric it was made under — the SCORE's own
              version, so a call scored on the door rubric before approval keeps saying so (never hidden). */}
          {channel && channel !== "in_person" && (
            <p className="mb-2 text-[11px] text-muted">
              {state.pitch.rubricVersion === REMOTE_RUBRIC_VERSION
                ? "Scored with the phone & video rubric."
                : "Scored with the door rubric — this call was scored before the phone & video rubric was approved."}
            </p>
          )}
          <PitchDetail
            pitch={state.pitch}
            {...(onSeek ? { onSeek } : {})}
            onDispute={(item) => setDisputing(item)}
          />
          {/* RSS Phase 14b (0416; Gong F15.16): what the managers attached to the elements this call missed or partly hit.
              From the score on screen, so it shows nothing the viewer couldn't already see. Each scorecard's own
              resources (0453): the phone & video rubric's, or the in-person one's. */}
          {state.pitch.rubricVersion === REMOTE_RUBRIC_VERSION && <LowScoreResources elements={state.pitch.elements} rubric="remote" />}
          {state.pitch.rubricVersion === RUBRIC_VERSION && <LowScoreResources elements={state.pitch.elements} rubric="in_person" />}
          <RescoreControl sessionId={sessionId} onDone={load} />
        </>
      )}

      {rubricOpen && (
        <ScoringRubricSheet
          onClose={() => setRubricOpen(false)}
          version={state.kind === "scored" ? state.pitch.rubricVersion : channel === "phone" || channel === "video" ? REMOTE_RUBRIC_VERSION : undefined}
        />
      )}
      {disputing && state.kind === "scored" && (
        <DisputeSheet
          pitchId={state.pitch.id}
          item={disputing}
          onClose={() => setDisputing(null)}
        />
      )}
    </section>
  );
  // Coaching mode's call page (founder edits 2026-12-18): the not-yet-scored card is crossed out — a scored call keeps
  // the whole Pitch Score ("make sure to keep this score section"); an unscored one is kept, collapsed.
  return collapseUnscored && state.kind === "unscored" ? <Collapsible label="Pitch Score — not scored yet">{body}</Collapsible> : body;
}

/**
 * Re-score — managers only (RSS Phase 0 step 5, Gong F15.15, decision D3).
 *
 * Shown on the manager's flag from useIsSalesCoachManager; the SERVER decides (resolveScoreRequest) and
 * refuses a rep or a manager's own pitch with a sentence, which is shown as-is. A reason is required, as
 * for an override, and the copy says what happens: the current score is kept in the history first, and
 * earlier overrides are not carried over — the count comes back so the manager knows to review them.
 */
function RescoreControl({ sessionId, onDone }: { sessionId: string; onDone: () => Promise<void> | void }) {
  const isManager = useIsSalesCoachManager();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // A re-score that got no answer may have run, and the score read again cannot show whether it did (a re-score keeps the
  // pitch's id). While the reason is the one sent, the button reads "Re-score again anyway" with a line saying so, so
  // one press cannot run it twice by accident and the same re-score can still be asked for (supervisor round 39, broken
  // 2: the only way out was to change the reason). A ref stops a double click before the re-render.
  const [held, setHeld] = useState<string | null>(null);
  const sending = useRef(false);
  const isHeld = held !== null && reason.trim() === held;

  if (!isManager) return null;

  const submit = async () => {
    if (sending.current) return;
    if (reason.trim().length < 3) {
      setMsg("Say why it needs re-scoring (at least a few words).");
      return;
    }
    const sent = reason.trim();
    sending.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const res = await sendJson(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, reason: sent }),
      });
      const body = res.j as { error?: string; earlierOverrides?: number };
      if (res.unknown) {
        setHeld(sent);
        void Promise.resolve(onDone()).catch(() => {});
        return;
      }
      if (!res.ok) {
        setMsg(body.error ?? "This pitch could not be re-scored.");
        return;
      }
      setHeld(null);
      setOpen(false);
      setReason("");
      const n = body.earlierOverrides ?? 0;
      setMsg(
        n > 0
          ? `Re-scored. The previous score is kept in its history. ${n} earlier ${n === 1 ? "override was" : "overrides were"} not carried over — review ${n === 1 ? "it" : "them"} against the new grades.`
          : "Re-scored. The previous score is kept in its history."
      );
      await onDone();
    } catch {
      // The re-score was saved; only the read after it failed.
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 border-t border-default pt-3">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="text-[11px] font-semibold text-brand hover:underline">
          Re-score this pitch
        </button>
      ) : (
        <div className="space-y-2">
          <label className="block text-[11px] text-muted">
            Why does it need re-scoring? The current score is kept in its history first.
            <textarea
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              // Read-only while it is sent: the box closes when it answers, so words typed then would be lost.
              readOnly={busy}
              rows={2}
              maxLength={500}
              className="mt-1 w-full rounded-lg border border-default bg-base p-2 text-xs text-primary"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
              {isHeld ? "Re-score again anyway" : "Re-score"}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-lg border border-default px-3 py-1.5 text-xs text-muted hover:text-primary">
              Cancel
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p className="mt-2 text-[11px] text-secondary" role="status">
          {msg}
        </p>
      )}
      {isHeld && (
        <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300" role="status">
          The server did not answer, so this pitch may have been re-scored, and the score above cannot show whether it was: pressing Re-score again anyway re-scores it once more, with the current score kept in its history.
        </p>
      )}
    </div>
  );
}

/**
 * The dispute form.
 *
 * Deliberately says what happens next and what does NOT: filing one does not change the score.
 * A rep who believes complaining re-scores the pitch will file more of them and trust the number
 * less, and the manager gets a queue instead of a signal.
 */
/** A dispute whose answer never came. Module-private: this file is a component, not a page, but nothing else needs it. */
const DISPUTE_MAY_HAVE_GONE =
  "The server did not answer, so this dispute may have reached your manager. You can't see your disputes here to check, so please don't send it again: ask your manager whether it arrived, and send it again only if it did not.";

function DisputeSheet({
  pitchId,
  item,
  onClose,
}: {
  pitchId: string;
  item: { itemId?: string; timestampS?: number };
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<"sent" | "failed" | "unsure" | null>(null);
  const dialogRef = useDialog(onClose);

  const send = async () => {
    if (!note.trim() || sending) return;
    setSending(true);
    try {
      const res = await sendJson(`${ENDPOINT}/dispute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pitchId, note: note.trim(), ...item }),
      });
      // Only a confirmed 200 says "sent". Telling a rep their dispute was filed when it was not
      // is worse than an error they can retry — they stop asking and the grade stands unchallenged.
      // No answer at all is neither: the dispute may have reached the manager, so "Nothing was recorded" would be untrue
      // and a second send would file it twice.
      setResult(res.ok ? "sent" : res.unknown ? "unsure" : "failed");
    } catch {
      setResult("failed");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center sm:justify-center bg-black/60" onClick={() => dialogRef.requestClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Dispute a score"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-base border border-default sm:rounded-2xl rounded-t-2xl p-5"
      >
        <h3 className="text-sm font-semibold text-primary">Dispute a score</h3>
        <p className="mt-1 text-[11px] text-muted leading-relaxed">
          {item.itemId ? `About ${item.itemId}. ` : ""}
          This goes to your manager with the timestamp. It does not change the score — a manager
          reviews it and any change they make is logged.
        </p>

        {result === "sent" ? (
          <>
            <p className="mt-4 text-xs text-primary">Sent. Your manager will see it with the moment attached.</p>
            <button type="button" onClick={onClose} className="mt-4 w-full rounded-xl border border-default px-4 py-2 text-sm font-semibold text-primary">
              Done
            </button>
          </>
        ) : (
          <>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={4}
              aria-label="What was wrong with this score?"
              placeholder="What did the scorer get wrong?"
              className="mt-3 w-full rounded-xl border border-default bg-surface p-3 text-sm text-primary"
            />
            {result === "failed" && (
              <p role="alert" className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
                That didn&apos;t send. Nothing was recorded — please try again.
              </p>
            )}
            {result === "unsure" && (
              // Not "check before trying again" (supervisor B2): a rep has no screen listing their disputes, so there is
              // nothing to check. The line says what to do instead, and promises nothing the code does not keep.
              <p role="alert" className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
                {DISPUTE_MAY_HAVE_GONE}
              </p>
            )}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-default px-4 py-2 text-sm font-semibold text-primary">
                Cancel
              </button>
              <button
                type="button"
                onClick={send}
                disabled={!note.trim() || sending}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-ember-400 px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-ember-500 disabled:opacity-50"
              >
                {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
                Send
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
