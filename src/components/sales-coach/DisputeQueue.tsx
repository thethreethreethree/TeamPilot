"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { Loader2, Flag, AlertTriangle, Check } from "lucide-react";
import type { DisputeRow } from "@/lib/coach/pitchScore/readDisputes";
import { itemKindInAnyRubric } from "@/lib/coach/pitchScore/rubricRegistry";
import { namingSignedOut } from "@/lib/http/signedOut";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * The manager's side of a dispute.
 *
 * WHY IT EXISTS. The rep-facing dispute shipped first, and it told reps "this goes to your
 * manager" while no manager had anywhere to read it. That is the same dead end the dispute itself
 * was built to close, displaced one step — and displacing a dead end is not closing it. This is
 * the other half.
 *
 * SUPERSEDED CONSTRAINT, recorded rather than quietly overwritten (2026-09-21). This file
 * originally read: *"WHAT IT DELIBERATELY CANNOT DO: change a score … if replying could adjust
 * points, the leaderboard would become quietly editable by whoever handles the most complaints."*
 * That reasoning was sound and its conclusion was wrong, and the difference is the word QUIETLY.
 * The founder's decision the same day — and the rubric's own implementation notes (p.7), *"Manager
 * override: managers can adjust any bonus or violation, with the change logged"* — is that a
 * manager MAY move the number, under conditions that make it the opposite of quiet:
 *
 *   · a reason is required, at three levels, and the REP reads it on their own pitch detail;
 *   · the log is append-only, so a correction cannot later be tidied away;
 *   · the recompute runs through the same scorer, so a corrected pitch is not scored by hand.
 *
 * The original fear is still real and is still defended — just by the audit trail instead of by
 * refusal. REPLYING alone remains score-neutral, and the copy still says so, because a manager who
 * assumes a reply adjusts the score will leave the rep's number wrong while believing they fixed
 * it. Correcting is now a separate, explicit action on the same card.
 *
 * Empty and failed are DIFFERENT states, and the distinction is the point: "no open disputes" is
 * something a manager acts on by closing the tab, which is the worst possible response to a queue
 * that is actually full and merely unreadable.
 */

const ENDPOINT = "/api/coach/sales-session/pitch-score/disputes";
const OVERRIDE_ENDPOINT = "/api/coach/sales-session/pitch-score/override";

const NOTHING_RECORDED = "That didn't save. Nothing was recorded — please try again.";
// A reply the queue read again does not show: a reply answers the dispute, and an answered dispute shows as Answered, so
// one still open was probably not answered, and Reply again anyway sends it once more (sweep 2026-12-25: the only way
// out was to change the reply).
const REPLY_UNKNOWN =
  "The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.";
// The queue does not carry scores, so it cannot show whether a correction landed: the person checks the call's score,
// and Correct and reply again anyway is there for a correction that did not land (sweep 2026-12-25).
const CORRECT_UNKNOWN =
  "The server did not answer, so the score may have been corrected. The queue was read again, but it does not show scores: check the call's score, and press Correct and reply again anyway only if it was not corrected, since each correction is logged.";
// A newer read of the queue replaced the one after the write: that is not a failed read, so nothing says it could not be
// read (cross-exam round 36, D6). Its line offers Try again, which reads the queue for this card.
const REPLY_NEWER =
  "The server did not answer, so the reply may have been saved. Another read of the queue replaced the one for this reply: Try again reads it before replying again.";
const CORRECT_NEWER =
  "The server did not answer, so the score may have been corrected. Another read of the queue replaced the one for this correction: Try again reads it before correcting again.";
// The same, when the queue could not be read again either: the list on screen is the old one, so it is not offered as
// the thing to check. The line offers Try again, which reads the queue and keeps the note; reloading the page, which it
// used to advise, threw the note away (supervisor round 38).
const REPLY_UNREAD =
  "The server did not answer, so the reply may have been saved, and the queue could not be read again. Try again to read it before replying again.";
const CORRECT_UNREAD =
  "The server did not answer, so the score may have been corrected, and the queue could not be read again. Try again to read it, and check the call's score before correcting it again.";

/**
 * What a refused answer says. null when it says nothing (a gateway page, a body cut off, a 5xx with no sentence): that
 * is as unknown as no answer, and the change may have been made (2026-12-24).
 */
async function refusal(res: Response): Promise<string | null> {
  const body = namingSignedOut(res.status, await res.json().catch(() => null)) as { error?: unknown } | null;
  // A refusal is made before anything is written, so it still says nothing was recorded.
  if (typeof body?.error === "string" && body.error.trim()) return `${body.error.trim().replace(/[^.!?]$/, "$&.")} Nothing was recorded.`;
  return res.status >= 500 ? null : NOTHING_RECORDED;
}

/**
 * Which vocabulary an item id belongs to, asked of the rubric rather than parsed from the id.
 *
 * The id happens to be prefixed (`close.paperwork`, `bonus.directv`, `viol.talkingOver`) and
 * splitting on the dot would work today. It would also be a second, silent definition of what
 * makes something a bonus — and the day a rubric adds an element under a new prefix, the UI would
 * offer the wrong controls for it while every test still passed (§2.2). The rubric is the
 * authority; this asks it.
 *
 * Null means no rubric knows the id: a retired item, or a whole-score dispute.
 * Either way there is nothing safe to correct, and the server would refuse it anyway.
 */
function itemKindOf(itemId: string | null): "element" | "bonus" | "violation" | null {
  // Every rubric, not only the door one (2026-11-25): a phone/video score's phone-only items are correctable too.
  return itemKindInAnyRubric(itemId);
}

/** What a manager can set an item to, by kind. Mirrors the route's own enum. */
const VALUE_OPTIONS: Record<"element" | "bonus" | "violation", { value: string; label: string }[]> = {
  element: [
    { value: "hit", label: "Hit" },
    { value: "partial", label: "Partial" },
    { value: "missed", label: "Missed" },
    // 0331 (founder 2026-11-24, managers only): the item couldn't happen on this call; its points leave the section's
    // maximum and the section is scaled, like Objection handling when no objection is raised.
    { value: "na", label: "Doesn't apply to this call" },
  ],
  bonus: [
    { value: "awarded", label: "Award it" },
    { value: "removed", label: "Take it back" },
  ],
  violation: [
    { value: "awarded", label: "It stands" },
    { value: "removed", label: "Clear it" },
  ],
};

type State =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; disputes: DisputeRow[] };

/** Short, human date for a filed-at timestamp. */
function filedAtLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
        " · " +
        d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function mmss(totalSeconds: number): string {
  return `${Math.floor(totalSeconds / 60)}:${String(Math.floor(totalSeconds % 60)).padStart(2, "0")}`;
}

export function DisputeQueue({ repName, module = "sales_coach" }: { repName?: (repId: string) => string; module?: "sales_coach" | "remote_sales" }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [showAnswered, setShowAnswered] = useState(false);
  // A reply or correction refused because the call was erased: the queue is read again, which leaves that dispute out,
  // and this line says why the card went (supervisor round 73).
  const [erasedGone, setErasedGone] = useState(false);

  // The answered toggle stays clickable while a read is in flight; only the newest read may land.
  const loadSeq = useRef(0);
  // quiet: read again while the list stays on screen, so a card's typed note survives (a check after a lost answer,
  // 2026-12-24). A quiet read that fails keeps the list it had. Resolves to whether this read landed, so a line after
  // a lost answer says "read again" only when it was. SUPERSEDED: a newer read replaced this one, which is not a failure
  // (cross-exam round 36, D6).
  const load = useCallback(async (quiet = false): Promise<boolean | typeof SUPERSEDED> => {
    const seq = ++loadSeq.current;
    if (!quiet) setState({ kind: "loading" });
    try {
      // Each module shows its own calls' disputes (the route filters by channel).
      const qs = new URLSearchParams({ ...(showAnswered ? { includeAnswered: "1" } : {}), ...(module === "remote_sales" ? { module } : {}) }).toString();
      const res = await fetch(`${ENDPOINT}${qs ? `?${qs}` : ""}`);
      if (!res.ok) {
        if (seq !== loadSeq.current) return SUPERSEDED;
        if (!quiet) setState({ kind: "failed" });
        return false;
      }
      const body = (await res.json()) as { disputes: DisputeRow[] };
      if (seq !== loadSeq.current) return SUPERSEDED;
      setState({ kind: "ready", disputes: body.disputes ?? [] });
      return true;
    } catch {
      if (seq !== loadSeq.current) return SUPERSEDED;
      if (!quiet) setState({ kind: "failed" });
      return false;
    }
  }, [showAnswered, module]);

  useEffect(() => {
    void load();
  }, [load]);

  // A link to one dispute (`#dispute-<pitch id>` from the bell or a call's "Adjust score") arrives before the list does,
  // so the browser had nothing to scroll to (supervisor round 2, 2026-12-24). Once the first list lands, scroll to the
  // named dispute; only once per visit, so a later reload (the answered toggle) does not jump the page.
  const scrolledToHash = useRef(false);
  useEffect(() => {
    if (state.kind !== "ready" || scrolledToHash.current || typeof window === "undefined") return;
    scrolledToHash.current = true;
    const hash = window.location.hash;
    if (!hash.startsWith("#dispute-")) return;
    // A hand-edited or truncated link can carry a bad escape; decodeURIComponent throws on it, and a throw here would take
    // the whole Coaching page down (cross-examination round 3). Such a link just doesn't scroll.
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    document.getElementById(id)?.scrollIntoView?.({ block: "start" });
  }, [state]);

  const openCount =
    state.kind === "ready" ? state.disputes.filter((d) => d.open).length : null;

  return (
    <section className="rounded-2xl border border-default bg-base p-4 sm:p-5">
      <header className="flex items-center justify-between gap-3 mb-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Flag className="w-4 h-4 text-brand" aria-hidden />
          Score disputes
          {openCount !== null && openCount > 0 && (
            <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
              {openCount} open
            </span>
          )}
        </h2>
        <button
          type="button"
          onClick={() => setShowAnswered((v) => !v)}
          className="text-[11px] font-semibold text-brand hover:underline"
        >
          {showAnswered ? "Open only" : "Show answered"}
        </button>
      </header>

      {state.kind === "loading" && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
          Loading…
        </p>
      )}

      {state.kind === "failed" && (
        // NOT an empty state. A manager who reads "no disputes" closes the tab.
        <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="flex items-start gap-2 text-xs text-primary">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
            <span>
              The dispute queue could not be loaded. This is not the same as having none — do not
              assume it is empty.
            </span>
          </p>
          <button type="button" onClick={() => void load()} className="mt-2 text-[11px] font-semibold text-brand hover:underline">
            Try again
          </button>
        </div>
      )}

      {erasedGone && (
        <p role="status" className="mb-3 text-xs text-muted">
          A dispute&apos;s call was erased at a customer&apos;s request, so it can&apos;t be answered and has left the queue.
        </p>
      )}

      {state.kind === "ready" && state.disputes.length === 0 && (
        <p className="text-xs text-muted">
          {showAnswered ? "No disputes have been filed." : "No open disputes."}
        </p>
      )}

      {state.kind === "ready" && state.disputes.length > 0 && (
        <ul className="space-y-3">
          {state.disputes.map((d) => (
            <DisputeCard
              key={d.id}
              dispute={d}
              repName={repName}
              onAnswered={() => void load()}
              onCheck={() => load(true)}
              onErased={() => {
                setErasedGone(true);
                void load(true);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function DisputeCard({
  dispute,
  repName,
  onAnswered,
  onCheck,
  onErased,
}: {
  dispute: DisputeRow;
  repName?: (repId: string) => string;
  onAnswered: () => void;
  /** Read the queue again without clearing it, after an answer that never arrived. Resolves to whether it was read. */
  onCheck: () => Promise<boolean | typeof SUPERSEDED>;
  /** The call was erased (a 410): nothing can be stored on it, so the queue reads again and leaves it out. */
  onErased: () => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  // What went wrong, in a sentence; null when nothing did.
  const [failed, setFailed] = useState<string | null>(null);
  const [newValue, setNewValue] = useState("");
  /**
   * The one state worth naming. A correction that landed while the reply failed is NOT a failure
   * and must not be reported as one: the score really did move, the log really does have the
   * reason, and the rep will read both on their own pitch detail. Telling the manager "that didn't
   * save" here would invite them to do it twice, and the second one is a second logged override on
   * a score that was already correct.
   */
  // "unread": the reply's answer was lost and the queue could not be read again either. "newer": a newer read of the
  // queue replaced the one after the reply, which is neither a read that worked nor one that failed (supervisor round 38).
  const [correctedButUnreplied, setCorrectedButUnreplied] = useState<false | "refused" | "unknown" | "unread" | "newer">(false);

  const kind = itemKindOf(dispute.itemId);

  // A reply or correction that may have landed (its answer was lost) holds its button while what it sent is unchanged:
  // the reply on the note, the correction on the note and the grade. A second press is a second reply on record or a
  // second logged override. A ref latch stops a double click before the re-render (supervisor round 36).
  // `read`: whether the queue was read after it. A read that worked turns the button into "… again anyway" (sweep
  // 2026-12-25); one that failed, or was replaced, keeps it waiting behind Try again. A correction known to have landed
  // ("landed") is never offered again.
  const [heldReply, setHeldReply] = useState<{ text: string; read: boolean } | null>(null);
  const [heldCorrect, setHeldCorrect] = useState<{ key: string; read: "read" | "unread" | "landed" } | null>(null);
  const [heldSaid, setHeldSaid] = useState<string | null>(null);
  const replyHeld = heldReply !== null && note.trim() === heldReply.text;
  const replyAgain = replyHeld && heldReply?.read === true;
  const correctHeld = heldCorrect !== null && `${newValue}\n${note.trim()}` === heldCorrect.key;
  const correctAgain = correctHeld && heldCorrect?.read === "read";
  const writingRef = useRef(false);
  const holdWith = (line: string) => {
    setHeldSaid(line);
    setFailed(line);
  };

  const send = async () => {
    if (!note.trim() || sending || (replyHeld && !replyAgain) || writingRef.current) return;
    writingRef.current = true;
    const sent = note.trim();
    setSending(true);
    setFailed(null);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: dispute.pitchId,
          ...(dispute.itemId ? { itemId: dispute.itemId } : {}),
          note: note.trim(),
        }),
      });
      // Only a confirmed 200 counts. Reporting a reply as saved when it was not leaves the rep in
      // silence — the exact state filing a dispute was meant to end.
      if (res.ok) return onAnswered();
      const why = await refusal(res);
      if (why === null) throw new Error("no answer");
      setFailed(why);
      if (res.status === 410) onErased();
    } catch {
      // The reply may have been saved: replying again would put a second reply on record (2026-12-24). A read that shows
      // it answered settles the card on its own; otherwise Reply says what the read showed.
      const read = await onCheck();
      setHeldReply({ text: sent, read: read === true });
      holdWith(read === true ? REPLY_UNKNOWN : read === SUPERSEDED ? REPLY_NEWER : REPLY_UNREAD);
    } finally {
      setSending(false);
      writingRef.current = false;
    }
  };

  /**
   * Correct the item, then answer the dispute — in that order, and the order is the design.
   *
   * The correction is the thing the rep is owed; the reply is how they hear about it in the queue
   * they filed from. If the order were reversed, a failed correction would leave a reply on record
   * saying the score was fixed when it was not, which is a worse lie than silence.
   *
   * The manager's note IS the reason. Making them type the same sentence twice is how a required
   * field becomes "asdf" — and this particular required field is the one the rep reads.
   */
  const correct = async () => {
    if (!note.trim() || !newValue || !kind || !dispute.itemId || sending || (correctHeld && !correctAgain) || writingRef.current) return;
    writingRef.current = true;
    const sent = note.trim();
    const sentKey = `${newValue}\n${sent}`;
    const lostCorrection = async () => {
      const read = await onCheck();
      setHeldCorrect({ key: sentKey, read: read === true ? "read" : "unread" });
      holdWith(read === true ? CORRECT_UNKNOWN : read === SUPERSEDED ? CORRECT_NEWER : CORRECT_UNREAD);
    };
    setSending(true);
    setFailed(null);
    setCorrectedButUnreplied(false);
    let res: Response;
    try {
      res = await fetch(OVERRIDE_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: dispute.pitchId,
          itemType: kind,
          itemId: dispute.itemId,
          newValue,
          reason: note.trim(),
        }),
      });
    } catch {
      // The score may have moved: correcting again is a second logged override (the reason the state below exists).
      await lostCorrection();
      setSending(false);
      writingRef.current = false;
      return;
    }
    try {
      if (!res.ok) {
        const why = await refusal(res);
        if (why === null) await lostCorrection();
        else setFailed(why);
        if (why !== null && res.status === 410) onErased();
        return;
      }
      // The score moved: Correct and reply stays off for these words, so it is never corrected twice.
      setHeldCorrect({ key: sentKey, read: "landed" });
      // The score has moved. From here nothing can un-move it, so no later failure may be
      // reported as though the correction did not happen.
      const answered: true | "refused" | "unknown" = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pitchId: dispute.pitchId,
          ...(dispute.itemId ? { itemId: dispute.itemId } : {}),
          note: note.trim(),
        }),
      }).then(
        async (r) => (r.ok ? true : (await refusal(r)) === null ? "unknown" : "refused"),
        () => "unknown" as const,
      );

      if (answered === true) onAnswered();
      else if (answered === "refused") setCorrectedButUnreplied("refused");
      else {
        // The reply may have been saved too: Reply waits for the queue to be read, and once a read still shows the
        // dispute open it offers Reply again anyway.
        setHeldReply({ text: sent, read: false });
        const read = await onCheck();
        if (read === true) setHeldReply({ text: sent, read: true });
        setCorrectedButUnreplied(read === false ? "unread" : read === SUPERSEDED ? "newer" : "unknown");
      }
    } finally {
      setSending(false);
      writingRef.current = false;
    }
  };

  const who = repName?.(dispute.repId) ?? "A rep";
  // Try again on a line whose read failed (or was replaced): reads the queue again, keeping the note, and says what that
  // read found; a read that worked offers the button again on purpose.
  const retryHeld = async () => {
    const read = await onCheck();
    const reply = failed === REPLY_UNREAD || failed === REPLY_NEWER || (failed === null && replyHeld);
    if (read === true) {
      if (reply) setHeldReply((h) => (h ? { ...h, read: true } : h));
      else setHeldCorrect((h) => (h && h.read === "unread" ? { ...h, read: "read" } : h));
      holdWith(reply ? REPLY_UNKNOWN : CORRECT_UNKNOWN);
    } else if (read === SUPERSEDED) holdWith(reply ? REPLY_NEWER : CORRECT_NEWER);
    else holdWith(reply ? REPLY_UNREAD : CORRECT_UNREAD);
    return read;
  };
  const retryCorrected = async () => {
    const read = await onCheck();
    if (read === true) {
      setHeldReply((h) => (h ? { ...h, read: true } : h));
      setCorrectedButUnreplied("unknown");
    } else if (read === SUPERSEDED) setCorrectedButUnreplied("newer");
    return read;
  };
  const readFailedLine = (line: string) => line === REPLY_UNREAD || line === CORRECT_UNREAD || line === REPLY_NEWER || line === CORRECT_NEWER;
  // A held line is about the words sent: it goes once the note (or the grade) changes (supervisor round 38).
  const shownFailed = failed !== null && !(failed === heldSaid && !replyHeld && !correctHeld) ? failed : null;

  return (
    // The anchor the bell's "#dispute-<pitchId>" and "Adjust score" links land on.
    <li id={`dispute-${dispute.pitchId}`} className="scroll-mt-20 rounded-xl border border-default bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-primary">
          {who} disputed{" "}
          {dispute.itemLabel ? (
            <span className="text-brand">{dispute.itemLabel}</span>
          ) : (
            <span className="text-brand">the whole score</span>
          )}
          {dispute.timestampS != null && (
            <span className="text-muted"> · at {mmss(dispute.timestampS)}</span>
          )}
        </p>
        <span className="shrink-0 text-[10px] text-muted">{filedAtLabel(dispute.filedAt)}</span>
      </div>

      {/* The rep filed this on somebody else's behalf. Saying so prevents the wrong conversation. */}
      {dispute.actorId && dispute.actorId !== dispute.repId && (
        <p className="mt-1 text-[10px] text-muted">Filed by someone other than the rep.</p>
      )}

      <p className="mt-2 text-[12px] text-secondary leading-relaxed whitespace-pre-wrap">
        {dispute.note}
      </p>

      {dispute.answer ? (
        <div className="mt-3 rounded-lg border border-default bg-base/40 p-3">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted">
            <Check className="w-3 h-3" aria-hidden />
            Answered
          </p>
          <p className="mt-1 text-[12px] text-secondary whitespace-pre-wrap">{dispute.answer.note}</p>
        </div>
      ) : (
        <div className="mt-3">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={2000}
            aria-label={`Reply to this dispute`}
            placeholder="What did you find when you listened back?"
            className="w-full rounded-lg border border-default bg-base p-2.5 text-[12px] text-primary"
          />
          {shownFailed && readFailedLine(shownFailed) ? (
            <LoadFailedLine onRetry={retryHeld} className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              {shownFailed}
            </LoadFailedLine>
          ) : shownFailed ? (
            <p role="alert" className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              {shownFailed}
            </p>
          ) : null}

          {/*
            The correction control. Present only when the dispute names an item the CURRENT rubric
            knows: a whole-score dispute has no single thing to change, and a retired item cannot
            be re-graded under a rubric that no longer contains it. In both cases the manager still
            has the reply, so the card never becomes a dead end — it just cannot offer a correction
            it would not be able to make.
          */}
          {kind && (
            <div className="mt-3 rounded-lg border border-default bg-base/40 p-3">
              <label
                htmlFor={`correct-${dispute.id}`}
                className="block text-[10px] font-semibold uppercase tracking-widest text-muted"
              >
                If they&apos;re right, correct it
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  id={`correct-${dispute.id}`}
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  className="rounded-lg border border-default bg-surface px-2 py-1.5 text-[12px] text-primary"
                >
                  <option value="">Leave as scored</option>
                  {VALUE_OPTIONS[kind].map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={correct}
                  disabled={!note.trim() || !newValue || sending || (correctHeld && !correctAgain)}
                  className="inline-flex items-center gap-2 rounded-lg border border-brand/50 px-3 py-1.5 text-[12px] font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
                >
                  {sending && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
                  {correctAgain ? "Correct and reply again anyway" : "Correct and reply"}
                </button>
              </div>
              {/*
                The reason requirement, said before they hit the button rather than as a 400 after.
                It is also the honest description of what happens: this box becomes the sentence
                the rep reads next to their changed score.
              */}
              <p className="mt-2 text-[10px] text-muted">
                Your note becomes the reason, and {who} will see it on their pitch. Logged and
                permanent.
              </p>
            </div>
          )}

          {(replyHeld || correctHeld) && !correctedButUnreplied && failed !== heldSaid && (
            (replyHeld ? replyAgain : correctAgain) ? (
              <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                {replyHeld ? REPLY_UNKNOWN : CORRECT_UNKNOWN}
              </p>
            ) : (
              <LoadFailedLine onRetry={retryHeld} className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                {replyHeld
                  ? "This reply may have been saved already, and the queue has not been read since. Reply waits, because pressing it again would put a second reply on record if it went."
                  : "This correction may have been made already, and the queue has not been read since. Correct and reply waits, because each correction is logged."}
              </LoadFailedLine>
            )
          )}

          {correctedButUnreplied === "unread" && (
            <LoadFailedLine onRetry={retryCorrected} className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
              The score was corrected and {who} will see it. The server did not answer the reply, so it may have been saved,
              and the queue could not be read again. Try again to read it before replying, and don&apos;t correct it again.
            </LoadFailedLine>
          )}

          {/* A newer read replaced the one for this reply: Try again reads the queue for it, where "check the queue" had no
              button to do so (sweep 2026-12-25). */}
          {correctedButUnreplied === "newer" && (
            <LoadFailedLine onRetry={retryCorrected} className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
              The score was corrected and {who} will see it. The server did not answer the reply, so it may have been
              saved. Another read of the queue replaced the one for this reply: Try again reads it before replying, and
              don&apos;t correct it again.
            </LoadFailedLine>
          )}

          {correctedButUnreplied && correctedButUnreplied !== "unread" && correctedButUnreplied !== "newer" && (
            <p role="status" className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
              {correctedButUnreplied === "unknown" ? (
                <>
                  The score was corrected and {who} will see it. The server did not answer the reply, and the queue read
                  just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway
                  sends it once more. Don&apos;t correct it again.
                </>
              ) : (
                <>
                  The score was corrected and {who} will see it. The reply didn&apos;t send — don&apos;t
                  correct it again; just reply.
                </>
              )}
            </p>
          )}

          <div className="mt-2 flex items-center justify-between gap-3">
            {/* Stated, not implied. A manager who assumes replying adjusts the score will reply
                and believe the rep's number changed. */}
            <p className="text-[10px] text-muted">
              Replying on its own does not change the score.
            </p>
            <button
              type="button"
              onClick={send}
              disabled={!note.trim() || sending || (replyHeld && !replyAgain)}
              className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-ember-400 px-3 py-1.5 text-[12px] font-semibold text-ink-950 hover:bg-ember-500 disabled:opacity-50"
            >
              {sending && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
              {replyAgain ? "Reply again anyway" : "Reply"}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
