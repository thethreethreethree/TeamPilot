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
import { answerMayHaveLanded, sendJson } from "@/lib/http/fetchJson";
import { BUSY_RUN_LINE, BUSY_RUN_NONE, BUSY_RUN_UNREAD, busyRunSentence, lostVerdict, markLost, startLostRun, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { RUN_CLAIMS } from "@/lib/http/webRunWindows";
import { isSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { comesBackSentence, holdForHolder, lostRunEndsAt, stoppedRunLine } from "@/lib/http/lostAnswer";
import { PITCH_SCORE_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";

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
  // `reread`: the failure was a read, so Try again reads again rather than running a paid scoring (review round 41).
  | { kind: "failed"; message: string; retryable: boolean; reread?: boolean }
  // A first score whose answer was lost (review round 43): it may have been stored, or may still be running. The paid
  // button is held behind a read-only Check again ("running") or Try again ("unread") until a read settles it.
  // `busy`: the route's sentence when the press was answered 409 `building` (fixer 34 follow-up, review round 50).
  | { kind: "lost"; phase: "running" | "unread"; signedOut?: boolean; busy?: string }
  | { kind: "scored"; pitch: StoredPitch };

const ENDPOINT = "/api/coach/sales-session/pitch-score";
/** Whether the pitch-score route takes a run claim (RUN_CLAIMS, review round 49): a 504 there is held until the claim goes stale. */
const SCORE_CLAIMED = RUN_CLAIMS["POST coach/sales-session/pitch-score"].claimed;
/** The pitch-score route's maxDuration (src/app/api/coach/sales-session/pitch-score/route.ts). */
const SCORE_MAX_S = 60;
/**
 * The run holding the call's pitch_score claim may be the server's own grading after the call (scoreSessionOnce, in a
 * route allowed PITCH_SCORE_HOLDER_MAX_S), and the route clears a stale claim by that window (review round 50). So a busy
 * answer is held that long from the press, and a timeout (504/408) until the claim goes stale by it.
 */
function scoreHeldByServer(run: LostRun, status: number | null): LostRun {
  const lost = markLost(run, status, SCORE_CLAIMED);
  return lost.timedOut ? markLost(holdForHolder(run, PITCH_SCORE_HOLDER_MAX_S), status, SCORE_CLAIMED) : lost;
}
const SCORE_LOST_RUNNING =
  "The server has not answered yet, so this pitch may still be being scored. Use Check again in a minute to read the score before scoring again, so it is not scored twice.";
const SCORE_LOST_UNREAD =
  "The server did not answer, so this pitch may have been scored, and the score could not be read. Use Try again to read it before scoring again, so it is not scored twice.";
const SCORE_LOST_NONE = "The server did not answer, and the pitch was not scored. You can score it now.";
/** The read after a lost score was refused for the sign-in (review round 45): Try again alone cannot work. */
const SCORE_LOST_SIGNED_OUT = `${SIGNED_OUT} This pitch may have been scored: once you have, use Try again to read the score before scoring again, so it is not scored twice.`;
type ReadBody = { pitch: StoredPitch | null; visibility?: ScoreVisibility; hidden?: { visibility: ScoreVisibility } };
/** The platform stopped the scoring run (504/408) on a route that holds a run claim: held until the server lets it go. */
export const SCORE_LOST_STOPPED = stoppedRunLine("Scoring this pitch", "Score this pitch stays off");
/**
 * A held first score is kept in this tab per call (review round 49), so a reload inside its hold keeps Score this pitch
 * off instead of pressing into the server's claim. Any score read back is the one asked for, so a kept hold is judged the
 * same after a reload.
 */
export const SCORE_HOLD_SCOPE = "pitch-score";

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

  const show = useCallback((body: ReadBody) => {
    setState(body.pitch ? { kind: "scored", pitch: body.pitch } : body.hidden ? { kind: "hidden", visibility: body.hidden.visibility } : { kind: "unscored" });
    // The badge: who sees this score, when its scorecard (the call's channel) isn't on today's rule (0401/0402).
    setBadge(body.visibility ? VISIBILITY_BADGE[body.visibility] ?? null : null);
  }, []);
  // A read of the stored score: shown when it works, null when it failed (the screen keeps what it had).
  const reread = useCallback(async (): Promise<ReadBody | null> => {
    try {
      const res = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res.ok) return null;
      const body = (await res.json()) as ReadBody;
      show(body);
      return body;
    } catch {
      return null;
    }
  }, [sessionId, show]);
  const load = useCallback(async () => {
    // A failed READ is not an unscored pitch. Showing "Not scored yet" here would invite the
    // rep to spend an LLM call re-scoring a pitch that is already scored and simply unreadable.
    const body = await reread();
    if (!body) return setState({ kind: "failed", message: "Could not load this pitch's score.", retryable: true, reread: true });
    // A first score held before a reload (review round 49): still unscored, so it is held again until it settles.
    // unsaved-result: none (the pitch score and a re-score are stored and read back on load)
    const kept = body.pitch || body.hidden || lostRunRef.current ? null : readHold(SCORE_HOLD_SCOPE, sessionId);
    if (kept) {
      lostRunRef.current = runOfHold(kept);
      // A busy hold comes back busy (review round 50): it was another press's run, not this one's lost answer.
      busyRef.current = kept.busy ? BUSY_RUN_LINE : null;
      setScoreStopped(lostRunRef.current.timedOut ? kept.endsAt : false);
      setState({ kind: "lost", phase: "running", ...(kept.busy ? { busy: BUSY_RUN_LINE } : {}) });
    } else if (body.pitch || body.hidden) keepRun(SCORE_HOLD_SCOPE, sessionId, null);
  }, [reread, sessionId]);

  useEffect(() => {
    // A call started without the rubric has no score to read.
    if (!rubricOff) void load();
  }, [load, rubricOff]);

  // After a first score whose answer was lost: a read that shows a score (or a hidden one) settles it; a read that shows
  // none before the route's time is up means it may still be running, after it that nothing was stored.
  const lostRunRef = useRef<LostRun | null>(null);
  // When a stopped run's hold ends, for its line, or false (review round 49).
  const [scoreStopped, setScoreStopped] = useState<number | false>(false);
  // Another press's score held the route's claim when this press was answered: its sentence, or null (review round 50).
  const busyRef = useRef<string | null>(null);
  const settleLost = useCallback(async () => {
    let seen: LostRead;
    let signedOut = false;
    try {
      const res = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`);
      if (!res.ok) {
        signedOut = isSignedOut(res.status, await res.json().catch(() => null));
        throw new Error(String(res.status));
      }
      const body = (await res.json()) as ReadBody;
      if (body.pitch || body.hidden) {
        show(body);
        seen = "new";
      } else seen = "none";
    } catch {
      seen = "failed";
    }
    const v = lostVerdict(seen, lostRunRef.current);
    const run = lostRunRef.current;
    keepRun(SCORE_HOLD_SCOPE, sessionId, v === "running" || v === "failed" ? run : null, busyRef.current !== null);
    setScoreStopped(run?.timedOut ? lostRunEndsAt(run) : false);
    if (v === "new") return;
    const busy = busyRef.current ?? undefined;
    if (v === "none") return setState({ kind: "failed", message: busy ? BUSY_RUN_NONE : SCORE_LOST_NONE, retryable: true });
    setState({ kind: "lost", phase: v === "running" ? "running" : "unread", signedOut, ...(busy ? { busy } : {}) });
  }, [sessionId, show, setScoreStopped]);
  const score = async () => {
    setState({ kind: "scoring" });
    busyRef.current = null;
    lostRunRef.current = startLostRun(SCORE_MAX_S);
    let res: Response;
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
    } catch {
      // No answer: the score may have been stored, or may still be running. Read it before offering another paid run.
      await settleLost();
      return;
    }
    try {
      const body = (await res.json().catch(() => null)) as { error?: string; failure?: string } | null;
      // Another press's score for this call holds the route's claim: nothing was paid for, and that run stores the
      // score. Read it, and hold Score this pitch until that run could have finished (review round 50).
      const busyLine = busyRunSentence(res.status, body);
      if (busyLine) {
        busyRef.current = busyLine;
        if (lostRunRef.current) lostRunRef.current = holdForHolder(lostRunRef.current, PITCH_SCORE_HOLDER_MAX_S);
        await settleLost();
        return;
      }
      if ((res.ok && !body) || answerMayHaveLanded(res.status, body)) {
        // A 504 on the pitch-score route is held until its run claim goes stale (review round 49).
        if (lostRunRef.current) lostRunRef.current = scoreHeldByServer(lostRunRef.current, res.status);
        await settleLost();
        return;
      }
      if (!res.ok || !body) {
        setState({
          // The route's own message, not a generic one — it is the only thing that distinguishes
          // "nothing to grade" from "our scorer broke".
          kind: "failed",
          message: body?.error ?? "This pitch could not be scored.",
          // no_agent_turns will not change on a retry; the rest might.
          retryable: body?.failure !== "no_agent_turns",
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

      {state.kind === "lost" && state.phase === "running" && (
        <StillRunningLine onCheck={settleLost} className="text-xs text-amber-700 dark:text-amber-300">{scoreStopped ? `${SCORE_LOST_STOPPED} ${comesBackSentence(scoreStopped)}` : (state.busy ?? SCORE_LOST_RUNNING)}</StillRunningLine>
      )}
      {state.kind === "lost" && state.phase === "unread" && (
        <LoadFailedLine onRetry={settleLost} className="text-xs text-amber-700 dark:text-amber-300">{state.signedOut ? SCORE_LOST_SIGNED_OUT : state.busy ? BUSY_RUN_UNREAD : SCORE_LOST_UNREAD}</LoadFailedLine>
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
              onClick={state.reread ? () => void load() : score}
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
          <RescoreControl sessionId={sessionId} scoredAt={state.pitch.scoredAt ?? null} read={reread} />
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
const RESCORE_LOST_UNREAD =
  "The server did not answer, so this pitch may have been re-scored, and the score could not be read to check. Use Try again to read it before re-scoring, so it is not re-scored twice.";
const RESCORE_LOST_RUNNING =
  "The server has not answered yet, so the re-score may still be running. Use Check again in a minute to read the score before re-scoring, so it is not re-scored twice.";
const RESCORE_LOST_NONE =
  "The server did not answer, and the score was read again: it was not re-scored. Re-score again anyway to run it once more, with the current score kept in its history.";
/** The pitch-score route's maxDuration (src/app/api/coach/sales-session/pitch-score/route.ts). */
const RESCORE_MAX_S = 60;
/** A re-score the platform stopped (504/408) on a route that holds a run claim: held until the server lets it go. */
export const RESCORE_LOST_STOPPED = stoppedRunLine("The re-score", "Re-score this pitch stays off");
/**
 * A stopped re-score is kept in this tab per call (review round 49), so a reload inside its hold keeps Re-score off. A
 * stopped run stored nothing, so the score on screen after the reload is the one a new score is told apart from. A
 * re-score held behind another run (409 `building`) is kept too, with its busy line (review round 50), unless the score on
 * screen after the reload was stored after its press. A re-score that may still be going is not kept: its score shows
 * when it lands.
 */
export const RESCORE_HOLD_SCOPE = "pitch-rescore";

function RescoreControl({
  sessionId,
  scoredAt,
  read,
}: {
  sessionId: string;
  /** When the score on screen was stored (StoredPitch.scoredAt): a re-score stores it anew. */
  scoredAt: string | null;
  /** Read the score again; on a read that works the panel shows it. Null when the read failed (the panel keeps its score). */
  read: () => Promise<ReadBody | null>;
}) {
  const isManager = useIsSalesCoachManager();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // A re-score that got no answer may have run, or may still be running (review round 41). It is read first: the score's
  // stored time (scoredAt) changes when a re-score lands. While a read fails or the run may still be going, Re-score is
  // held behind a read-only Try again / Check again; only a read that works and shows it did not land, after the route's
  // time is up, offers "Re-score again anyway". The hold lives here and the panel keeps this control on screen while a
  // read fails, so it is never lost (it was, when the read after a re-score failed). A ref stops a double click.
  // `busy`: the route's sentence when the re-score was answered 409 `building` (review round 50).
  const [lost, setLost] = useState<{ phase: "failed" | "running" | "none"; reason: string; busy?: string } | null>(null);
  const lostRef = useRef<{ before: string | null; run: LostRun } | null>(null);
  const [reloadFailed, setReloadFailed] = useState(false);
  const sending = useRef(false);
  const held = lost !== null && lost.phase !== "none";
  // When a stopped re-score's hold ends, for its line, or false (review round 49).
  const [stoppedAt, setStoppedAt] = useState<number | false>(false);
  useEffect(() => {
    const kept = lostRef.current ? null : readHold(RESCORE_HOLD_SCOPE, sessionId);
    if (!kept || !(kept.stopped || kept.busy)) return;
    // The score on screen was stored after the press: the run it was held for has landed.
    if (scoredAt && kept.pressedAt !== undefined && Date.parse(scoredAt) > kept.pressedAt) return keepRun(RESCORE_HOLD_SCOPE, sessionId, null);
    lostRef.current = { before: scoredAt, run: runOfHold(kept) };
    setStoppedAt(kept.stopped ? kept.endsAt : false);
    setLost({ phase: "running", reason: "", ...(kept.stopped ? {} : { busy: BUSY_RUN_LINE }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per call: the score shown then is the one to compare
  }, [sessionId]);

  if (!isManager) return null;

  const readLost = async (): Promise<LostRead> => {
    const body = await read();
    if (!body) return "failed";
    const now = body.pitch?.scoredAt ?? null;
    return now && now !== (lostRef.current?.before ?? null) ? "new" : "none";
  };
  const settle = (seen: LostRead, sent: string, busyLine?: string) => {
    const v = lostVerdict(seen, lostRef.current?.run ?? null);
    const run = lostRef.current?.run ?? null;
    const stopped = (v === "running" || v === "failed") && run?.timedOut === true;
    const keep = stopped || ((v === "running" || v === "failed") && !!busyLine);
    keepRun(RESCORE_HOLD_SCOPE, sessionId, keep ? run : null, keep && !stopped);
    setStoppedAt(stopped && run ? lostRunEndsAt(run) : false);
    if (v === "new") {
      lostRef.current = null;
      setLost(null);
      setOpen(false);
      setReason((cur) => (cur.trim() === sent ? "" : cur));
      setMsg("Re-scored. The new score is shown above, and the previous one is kept in its history.");
      return;
    }
    setLost({ phase: v, reason: sent, ...(busyLine ? { busy: busyLine } : {}) });
  };
  const checkLost = async () => {
    if (!lost) return;
    settle(await readLost(), lost.reason, lost.busy);
  };

  const submit = async () => {
    if (sending.current || held) return;
    if (reason.trim().length < 3) {
      setMsg("Say why it needs re-scoring (at least a few words).");
      return;
    }
    const sent = reason.trim();
    sending.current = true;
    setBusy(true);
    setMsg(null);
    setReloadFailed(false);
    const run = startLostRun(RESCORE_MAX_S);
    const before = scoredAt;
    try {
      const res = await sendJson(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, reason: sent }),
      });
      const body = res.j as { error?: string; earlierOverrides?: number };
      if (res.unknown) {
        // A 504 on the pitch-score route is held until its run claim goes stale (review round 49).
        lostRef.current = { before, run: scoreHeldByServer(run, res.status) };
        settle(await readLost(), sent);
        return;
      }
      // Another press's re-score holds the route's claim: nothing was paid for, and that run stores its score. Read it,
      // and hold Re-score until that run could have finished (fixer 34 follow-up, review round 50).
      const busyLine = busyRunSentence(res.status, body);
      if (busyLine) {
        lostRef.current = { before, run: holdForHolder(run, PITCH_SCORE_HOLDER_MAX_S) };
        settle(await readLost(), sent, busyLine);
        return;
      }
      if (!res.ok) {
        setMsg(body.error ?? "This pitch could not be re-scored.");
        return;
      }
      lostRef.current = null;
      setLost(null);
      setOpen(false);
      setReason("");
      const n = body.earlierOverrides ?? 0;
      setMsg(
        n > 0
          ? `Re-scored. The previous score is kept in its history. ${n} earlier ${n === 1 ? "override was" : "overrides were"} not carried over — review ${n === 1 ? "it" : "them"} against the new grades.`
          : "Re-scored. The previous score is kept in its history."
      );
      // The re-score was saved; a read after it that fails keeps the old score on screen and says so.
      if (!(await read())) setReloadFailed(true);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const reloadAfter = async () => {
    if (await read()) setReloadFailed(false);
  };

  return (
    <div className="mt-3 border-t border-default pt-3">
      {!open ? (
        <button type="button" disabled={held} onClick={() => setOpen(true)} className="text-[11px] font-semibold text-brand hover:underline disabled:opacity-50">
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
              disabled={busy || held}
              onClick={() => void submit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-ember-400 px-3 py-1.5 text-xs font-semibold text-ink-950 disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
              {lost?.phase === "none" && reason.trim() === lost.reason ? "Re-score again anyway" : "Re-score"}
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
      {reloadFailed && (
        <LoadFailedLine onRetry={reloadAfter} className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">
          The new score could not be loaded, so the score above is the one from before.
        </LoadFailedLine>
      )}
      {lost?.phase === "failed" && !busy && (
        <LoadFailedLine onRetry={checkLost} className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{lost.busy ? BUSY_RUN_UNREAD : RESCORE_LOST_UNREAD}</LoadFailedLine>
      )}
      {lost?.phase === "running" && !busy && (
        <StillRunningLine onCheck={checkLost} className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{stoppedAt ? `${RESCORE_LOST_STOPPED} ${comesBackSentence(stoppedAt)}` : (lost.busy ?? RESCORE_LOST_RUNNING)}</StillRunningLine>
      )}
      {lost?.phase === "none" && !busy && (
        <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300" role="status">
          {lost.busy ? BUSY_RUN_NONE : RESCORE_LOST_NONE}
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
    <div className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[80] flex items-end sm:items-center sm:justify-center bg-black/60" onClick={() => dialogRef.requestClose()}>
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
