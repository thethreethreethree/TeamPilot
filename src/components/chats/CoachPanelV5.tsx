"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Loader2, MessageCircle, Send, Sparkles, X } from "lucide-react";
import type {
  CoachAnalysisRequest,
  CoachAnalysisResponse,
  CoachContextType,
  CoachContextPayload,
  CoachAnalysisMode,
  CoachFollowUpResponse,
} from "@/lib/coach/v5/types";
import { hapticSuccess } from "@/lib/pwa/haptics";
import { LearningHint } from "@/components/learning/LearningHint";
import { errorText } from "@/lib/http/errorText";
import { isSignedOut, namingSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";

/**
 * CoachPanelV5 — the conversational Coach surface.
 *
 * Replaces the v4.0 regex-primary chip with an LLM-primary panel that
 * supports:
 *   - Auto-Coach (passive, debounced) — Coach speaks only when needed
 *   - Ask-Coach (active) — user invokes; Coach speaks either way
 *   - Conversational follow-up (Sprint 3) — clickable starters + free-form input
 *   - Accept-gated-by-why flow (user sees the teaching BEFORE the
 *     accept option lands)
 *
 * Spec: docs/COACH_PROMPT_DESIGN.md
 */

const AUTO_DEBOUNCE_MS = 1500;
const MIN_DRAFT_CHARS_FOR_AUTO = 12;

type ActiveAnalysis = {
  request: CoachAnalysisRequest;
  response: CoachAnalysisResponse;
};

/** A turn in the conversation between user and Coach after the initial
 *  analysis has surfaced. The Coach's reply may carry an alternative
 *  revision the user can accept (replacing or augmenting the original
 *  improvement.suggestedRevision). */
type Turn =
  | { role: "user"; content: string }
  | { role: "coach"; content: string; alternativeRevision?: string; failed?: true };

// Said under a follow-up the Coach could not answer: the question itself leaves the thread and goes back in the box, so
// asking again neither shows it twice nor sends the failed exchange as part of the conversation (cross-exam round 18).
// Once a later question is answered, the notes left by earlier unanswered ones ("Your sign-in has ended…") have done
// their job, and kept above the answer they read like a current notice (supervisor round 22). A later failure replaces
// them too: after a sign-in and a timeout, only the timeout is still true (supervisor round 23).
const withoutFailed = (turns: Turn[]): Turn[] => turns.filter((t) => !(t.role === "coach" && t.failed));
const NOT_ANSWERED = "Your question is back in the box to ask again.";
// Asking again cannot work until the person has signed in, so a signed-out answer says that instead (supervisor round 21).
const NOT_ANSWERED_SIGNED_OUT = `${SIGNED_OUT} Your question is back in the box to ask once you have.`;
// When the box already holds other words (the person's own, or something typed since), the question does not go back over
// them, so the note says only what is true (supervisor round 25).
const NOT_ANSWERED_KEPT = "Your question did not get an answer: ask it again. The box keeps what you had typed.";
const NOT_ANSWERED_SIGNED_OUT_KEPT = `${SIGNED_OUT} Ask your question again once you have; the box keeps what you had typed.`;

type PanelState =
  | { kind: "idle" }
  | { kind: "analyzing"; mode: CoachAnalysisMode }
  | { kind: "showing"; active: ActiveAnalysis; turns: Turn[]; followingUp: boolean; latestStarters: string[] }
  | { kind: "error"; message: string };

export function CoachPanelV5({
  draft,
  contextType,
  contextPayload,
  onAcceptRevision,
  /** Allows the parent to trigger Ask-Coach mode externally — typically
   *  from an AskCoachButton in the composer footer. */
  askCoachToken,
}: {
  draft: string;
  contextType: CoachContextType;
  contextPayload: CoachContextPayload;
  onAcceptRevision?: (revision: string) => void;
  askCoachToken?: number;
}) {
  const [state, setState] = useState<PanelState>({ kind: "idle" });
  // The follow-up box lives here so a suggested question the Coach could not answer goes back into it too (supervisor
  // round 20): before, only a typed question came back, and a tapped one left the box empty under "back in the box".
  const [ask, setAsk] = useState("");
  // What the box holds when a follow-up fails decides what its note may promise (supervisor round 25).
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  });
  const askQuestion = (q: string) =>
    void sendFollowUp(q).then((answered) => {
      if (!answered) setAsk((cur) => (cur.trim() ? cur : q));
    });
  const debounceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const analysisGenRef = useRef(0);
  const lastAnalyzedDraftRef = useRef<string>("");

  /** The shared analyze function — used by both Auto-Coach and Ask-Coach. */
  const runAnalyze = async (mode: CoachAnalysisMode) => {
    // A follow-up still out belongs to the analysis being replaced: its answer must not land in the new one (round 23).
    analysisGenRef.current += 1;
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const request: CoachAnalysisRequest = {
      mode,
      draft,
      contextType,
      contextPayload,
    };

    setState({ kind: "analyzing", mode });

    try {
      const res = await fetch("/api/coach/v5/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!res.ok) {
        const errBody = namingSignedOut(res.status, await res.json().catch(() => null)) as { error?: string } | null;
        setState({
          kind: "error",
          message: errBody?.error ?? "Coach unavailable",
        });
        return;
      }
      const data = (await res.json()) as {
        response?: CoachAnalysisResponse;
        suppressed?: boolean;
      };
      if (controller.signal.aborted) return;
      if (data.suppressed || !data.response) {
        // Brain layer suppressed the call (e.g., §3.4 control window).
        // In auto mode, we stay silent. In ask mode, we surface it.
        if (mode === "ask") {
          setState({
            kind: "error",
            message: "Coach guidance is paused while the System learns your team's baseline.",
          });
        } else {
          setState({ kind: "idle" });
        }
        return;
      }
      const response = data.response;

      // Auto-Coach honesty rule: if Coach doesn't need to improve the
      // draft, stay silent. The user didn't ask. Don't interrupt them.
      if (mode === "auto" && !response.needsImprovement) {
        setState({ kind: "idle" });
        return;
      }

      setState({
        kind: "showing",
        active: { request, response },
        turns: [],
        followingUp: false,
        latestStarters: response.conversationStarters,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      setState({
        kind: "error",
        message: errorText(err, "Coach call failed"),
      });
    }
  };

  // ─── Auto-Coach debounce effect ─────────────────────────
  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    // Reset the panel on every draft change. Stale analyses must not
    // bleed across drafts (A14 + canonical-reset discipline carried
    // forward from v4.0 audit).
    // A follow-up still out belongs to the analysis this reset clears: its answer has nowhere to land, so it must count
    // as not answered and put the question back in the box (cross-exam round 24).
    analysisGenRef.current += 1;
    setState({ kind: "idle" });

    const trimmed = draft.trim();
    if (trimmed.length < MIN_DRAFT_CHARS_FOR_AUTO) return;
    // Skip auto-analyze if the draft hasn't actually changed (e.g., a
    // re-render with the same draft after the user dismisses the chip).
    if (trimmed === lastAnalyzedDraftRef.current) return;

    debounceRef.current = window.setTimeout(() => {
      lastAnalyzedDraftRef.current = trimmed;
      void runAnalyze("auto");
    }, AUTO_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, contextType]);

  // ─── Ask-Coach trigger ──────────────────────────────────
  useEffect(() => {
    if (askCoachToken === undefined) return;
    // askCoachToken is a counter the parent increments to request a
    // fresh Ask-Coach analysis. Skip the initial mount value of 0.
    if (askCoachToken === 0) return;
    // An automatic check still waiting on its 1.5-second pause would land after this one, cancel it and reset the
    // thread, or go quiet on a draft that needs no change (supervisor round 22). Asking is the check for this draft.
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    void runAnalyze("ask");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askCoachToken]);

  const dismiss = () => {
    analysisGenRef.current += 1;
    setState({ kind: "idle" });
  };

  const acceptRevision = (revision: string) => {
    // Suppress auto re-analysis on the revision text we just produced.
    // Without this, accepting the revision flips the parent's draft to
    // the Coach's own output, the useEffect on `draft` re-fires, and
    // 1.5s later the Coach gets called on its own text — wasteful and
    // structurally absurd (the Coach evaluating its own suggestion).
    //
    // We mark the trimmed revision as "already analyzed" so the next
    // draft-change effect sees draft === lastAnalyzedDraftRef and skips.
    // If the user then edits the revision themselves, the trim will
    // differ and analysis resumes correctly.
    lastAnalyzedDraftRef.current = revision.trim();
    // Phase 5.3 — success haptic pulse on accept. The user just
    // engaged with a teaching surface and chose to adopt the
    // revision; the celebratory double-tap signals the action
    // landed and reinforces the "this was worth it" feeling.
    hapticSuccess();
    onAcceptRevision?.(revision);
    analysisGenRef.current += 1;
    setState({ kind: "idle" });
  };

  /** Send a follow-up question to the Coach. Used by both clickable
   *  conversation starters and the free-form input. */
  // Resolves true when the Coach answered, false when it did not (the box puts the question back: FollowUpInput).
  const sendFollowUp = async (userQuestion: string): Promise<boolean> => {
    if (state.kind !== "showing") return false;
    const question = userQuestion.trim();
    if (!question) return false;
    const backInBox = () => {
      const cur = askRef.current.trim();
      return !cur || cur === question;
    };

    const userTurn: Turn = { role: "user", content: question };
    const turnsWithUser: Turn[] = [...state.turns, userTurn];
    const gen = analysisGenRef.current;
    // After a newer analysis, this answer is about a draft no longer on screen: dropped, and the box keeps the question.
    const superseded = () => analysisGenRef.current !== gen;

    setState({
      ...state,
      turns: turnsWithUser,
      followingUp: true,
    });

    try {
      const res = await fetch("/api/coach/v5/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draft,
          contextType,
          contextPayload,
          // A follow-up the Coach could not answer is not part of the conversation it is asked to continue.
          priorTurns: turnsWithUser.filter((t) => !(t.role === "coach" && t.failed)).map((t) => ({
            role: t.role,
            content: t.content,
          })),
          userQuestion: question,
        }),
      });

      if (superseded()) return false;
      if (!res.ok) {
        const errBody = namingSignedOut(res.status, await res.json().catch(() => null)) as { error?: string } | null;
        // The failure body can arrive after a newer analysis landed: its note belongs to the old one (cross-exam round 25).
        if (superseded()) return false;
        const errorTurn: Turn = {
          role: "coach",
          content: isSignedOut(res.status, errBody)
            ? (backInBox() ? NOT_ANSWERED_SIGNED_OUT : NOT_ANSWERED_SIGNED_OUT_KEPT)
            : `${(errBody?.error ?? "Coach unavailable").replace(/[.!?]\s*$/, "")}. ${backInBox() ? NOT_ANSWERED : NOT_ANSWERED_KEPT}`,
          failed: true,
        };
        // Refresh state freely — the user may have dismissed the panel
        // mid-call, in which case we silently no-op via the next check.
        setState((curr) =>
          curr.kind === "showing"
            ? {
                ...curr,
                turns: [...withoutFailed(curr.turns.filter((t) => t !== userTurn)), errorTurn],
                followingUp: false,
              }
            : curr
        );
        return false;
      }

      const data = (await res.json()) as {
        response?: CoachFollowUpResponse;
        suppressed?: boolean;
      };
      if (superseded()) return false;

      if (data.suppressed || !data.response) {
        const suppressedTurn: Turn = {
          role: "coach",
          content: "Coach is in §3.4 control window — guidance temporarily suppressed.",
        };
        setState((curr) =>
          curr.kind === "showing"
            ? {
                ...curr,
                turns: [...withoutFailed(turnsWithUser), suppressedTurn],
                followingUp: false,
              }
            : curr
        );
        return true;
      }

      const coachTurn: Turn = {
        role: "coach",
        content: data.response.reply,
        ...(data.response.alternativeRevision && {
          alternativeRevision: data.response.alternativeRevision,
        }),
      };

      setState((curr) =>
        curr.kind === "showing"
          ? {
              ...curr,
              turns: [...withoutFailed(turnsWithUser), coachTurn],
              followingUp: false,
              latestStarters: data.response!.conversationStarters,
            }
          : curr
      );
      return true;
    } catch (err) {
      if (superseded()) return false;
      const errorTurn: Turn = {
        role: "coach",
        content: `${errorText(err, "Follow-up call failed").replace(/[.!?]\s*$/, "")}. ${backInBox() ? NOT_ANSWERED : NOT_ANSWERED_KEPT}`,
        failed: true,
      };
      setState((curr) =>
        curr.kind === "showing"
          ? {
              ...curr,
              turns: [...withoutFailed(curr.turns.filter((t) => t !== userTurn)), errorTurn],
              followingUp: false,
            }
          : curr
      );
      return false;
    }
  };

  // ─── Render ─────────────────────────────────────────────

  if (state.kind === "idle") return null;

  if (state.kind === "analyzing") {
    return (
      <div
        className="mb-2 border border-ember-400/15 bg-ember-400/[0.03] rounded-lg px-3 py-1.5 flex items-center gap-2"
        role="status"
        aria-label="Coach analyzing the draft"
      >
        <Loader2 className="w-3 h-3 text-brand/60 animate-spin" aria-hidden />
        <span className="text-[10px] text-muted uppercase tracking-widest font-mono">
          {state.mode === "ask" ? "Coach is reading..." : "Sitting with what you wrote..."}
        </span>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div
        className="mb-2 border border-red-500/20 bg-red-500/[0.04] rounded-lg px-3 py-2 flex items-start gap-2"
        role="alert"
      >
        <span className="text-[11px] text-red-300/80 leading-relaxed flex-1">
          {state.message}
        </span>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="text-muted hover:text-secondary p-0.5"
        >
          <X className="w-3.5 h-3.5" aria-hidden />
        </button>
      </div>
    );
  }

  // state.kind === "showing"
  const { response } = state.active;
  return (
    <div
      className="mb-2 border border-ember-400/30 bg-ember-400/5 rounded-lg px-3 py-2.5"
      role="region"
      aria-label="Coach analysis"
    >
      <div className="flex items-start gap-2">
        <BookOpen className="w-3.5 h-3.5 text-brand mt-0.5 flex-shrink-0" aria-hidden />
        <div className="flex-1 min-w-0 space-y-2">
          {/* Affirmation — present for correct drafts or as a strength
              acknowledgment on improvable drafts. Always rendered first. */}
          {response.affirmation && (
            <div className="flex items-start gap-2">
              <Sparkles className="w-3 h-3 text-emerald-400 mt-0.5 flex-shrink-0" aria-hidden />
              <p className="text-xs text-primary leading-relaxed">
                {response.affirmation}
              </p>
            </div>
          )}

          {/* Improvement block — when Coach has a rewrite to offer. The
              "why" comes FIRST, then the suggestion. Accept is gated by
              the why having been displayed (it's right there above). */}
          {response.improvement && (
            <>
              <div className="rounded-lg bg-ember-400/10 border border-ember-400/30 p-2.5 space-y-2">
                <p className="text-[10px] uppercase tracking-widest font-mono text-brand">
                  Here's what I'm seeing
                </p>
                <p className="text-xs text-primary leading-relaxed">
                  {response.improvement.whyContext}
                </p>
              </div>

              <LearningHint
                as="block"
                category="Chat · Coach"
                title="The revision Coach offers"
                whatItIs="A rewrite of your draft in your own voice, with the one-line reason it reads better and the named principle it draws on."
                why="The why sits ABOVE the accept button on purpose. Coach shows you the reasoning before you can adopt the words, so you take the lesson, not just the text — the difference between growing and outsourcing."
                how="Read the reason first. If it lands, use it. If it doesn't fit what you actually meant, send as written or ask a follow-up — Coach guides, it never decides."
                principle="Adopt the reasoning, not just the rewrite. The words are disposable; the principle transfers."
              >
              <div className="rounded-lg bg-surface border border-default p-2.5 space-y-2">
                <p className="text-[10px] uppercase tracking-widest font-mono text-brand">
                  Want to try this?
                </p>
                <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">
                  {response.improvement.suggestedRevision}
                </p>
                <p className="text-[11px] text-secondary leading-relaxed border-l-2 border-ember-400/40 pl-2 italic">
                  {response.improvement.whySentence}
                </p>
                <p className="text-[10px] text-muted font-mono uppercase tracking-wider">
                  {response.improvement.principleCited.name}
                  {" — "}
                  {response.improvement.principleCited.book}
                  {response.improvement.secondaryPrinciple && (
                    <>
                      {" + "}
                      {response.improvement.secondaryPrinciple.name}
                    </>
                  )}
                </p>
              </div>
              </LearningHint>

              <LearningHint
                as="block"
                category="Chat · Coach"
                title="Use this revision, or send as written"
                whatItIs="Two choices: replace your draft with Coach's revision, or dismiss and send exactly what you wrote."
                why="Coach never overtakes. 'Send as written' is a first-class option, not a fallback — the point is a clearer message, and sometimes yours already is."
                how="'Use this revision' drops the rewrite into your composer to edit further. 'Send as written' keeps your words and closes the panel."
                principle="A suggestion you can freely refuse is guidance; one you can't is takeover."
              >
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    response.improvement && acceptRevision(response.improvement.suggestedRevision)
                  }
                  className="text-[11px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 px-2.5 py-1 rounded-md transition-colors"
                >
                  Use this revision
                </button>
                <button
                  type="button"
                  onClick={dismiss}
                  className="text-[11px] text-muted hover:text-secondary"
                >
                  Send as written
                </button>
              </div>
              </LearningHint>
            </>
          )}

          {/* Conversational turns — Sprint 3. Each user question + Coach
              reply pair renders here. The Coach's reply may carry an
              alternativeRevision the user can adopt directly. */}
          {state.turns.length > 0 && (
            <div className="pt-2 border-t border-ember-400/15 space-y-2">
              {state.turns.map((turn, i) => (
                <TurnBubble
                  key={i}
                  turn={turn}
                  onUseAlternative={(rev) => acceptRevision(rev)}
                />
              ))}
              {state.followingUp && (
                <div className="flex items-center gap-2 text-[10px] text-muted uppercase tracking-widest font-mono">
                  <Loader2 className="w-3 h-3 text-brand/60 animate-spin" aria-hidden />
                  Coach is thinking…
                </div>
              )}
            </div>
          )}

          {/* Conversation starters — clickable. Each click fires a
              follow-up call with the starter as the user's question. The
              starters update after each Coach reply. */}
          {!state.followingUp && state.latestStarters.length > 0 && (
            <LearningHint
              as="block"
              category="Chat · Coach"
              title="Ask Coach a follow-up"
              whatItIs="Suggested questions you can tap to keep the conversation going — they refresh after each of Coach's replies."
              why="The best coaching is a dialogue, not a verdict. These lower the cost of asking 'why' so the reasoning gets unpacked instead of just handed over."
              how="Tap one to send it, or type your own below. Coach answers in context of your draft and the thread."
              principle="The question you ask teaches more than the answer you're given."
            >
            <div className="pt-2 border-t border-ember-400/15">
              <p className="text-[10px] uppercase tracking-widest font-mono text-muted mb-1.5">
                {state.turns.length === 0 ? "You could ask me" : "Or ask"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {state.latestStarters.slice(0, 3).map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => askQuestion(q)}
                    className="text-[11px] text-left text-secondary hover:text-primary bg-surface hover:bg-ember-400/[0.08] border border-default rounded-full px-2.5 py-1 transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
            </LearningHint>
          )}

          {/* Free-form follow-up input — always available when the
              Coach is in showing state. The user can ask anything; the
              follow-up route handles it as a conversational turn. */}
          <LearningHint
            as="block"
            category="Chat · Coach"
            title="Ask Coach anything about this draft"
            whatItIs="A free-form input to ask Coach whatever you want about your message — tone, wording, what a recipient might hear."
            why="Canned suggestions can't anticipate your real question. This keeps you in the driver's seat: you interrogate the advice rather than absorbing it whole."
            how="Type a question and press Enter (Shift+Enter for a newline). Coach replies in the thread above and may offer an alternative revision."
            principle="Understanding is earned by asking, not by being told."
          >
          <FollowUpInput
            disabled={state.followingUp}
            value={ask}
            onChange={setAsk}
            onSend={sendFollowUp}
          />
          </LearningHint>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss coach"
          className="text-muted hover:text-secondary p-0.5"
        >
          <X className="w-3.5 h-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Render a single turn in the conversation — either user question or
 *  Coach reply. Coach replies may include an alternative revision the
 *  user can accept. */
function TurnBubble({
  turn,
  onUseAlternative,
}: {
  turn: Turn;
  onUseAlternative: (revision: string) => void;
}) {
  if (turn.role === "user") {
    return (
      <div className="flex items-start gap-2 pl-4">
        <MessageCircle className="w-3 h-3 text-muted mt-0.5 flex-shrink-0" aria-hidden />
        <p className="text-[11px] text-muted leading-relaxed italic flex-1 break-words">
          {turn.content}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2">
        <BookOpen className="w-3 h-3 text-brand mt-0.5 flex-shrink-0" aria-hidden />
        <p className="text-xs text-primary leading-relaxed flex-1 whitespace-pre-wrap break-words">
          {turn.content}
        </p>
      </div>
      {turn.alternativeRevision && (
        <div className="ml-5 rounded-lg bg-surface border border-default p-2 space-y-1.5">
          <p className="text-[10px] uppercase tracking-widest font-mono text-brand">
            Alternative revision
          </p>
          <p className="text-xs text-primary leading-relaxed whitespace-pre-wrap">
            {turn.alternativeRevision}
          </p>
          <button
            type="button"
            onClick={() => onUseAlternative(turn.alternativeRevision!)}
            className="text-[10px] font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 px-2 py-0.5 rounded-md transition-colors"
          >
            Use this instead
          </button>
        </div>
      )}
    </div>
  );
}

/** Free-form follow-up input. Enter sends; Shift+Enter newline. Cleared
 *  on send. Disabled while a follow-up call is in flight. A question the
 *  Coach did not answer comes back into the box (founder 2026-12-24): an
 *  empty box also let a sign-in that ended take the page with it. */
function FollowUpInput({
  disabled,
  value,
  onChange: setValue,
  onSend,
}: {
  disabled: boolean;
  value: string;
  onChange: (next: string | ((cur: string) => string)) => void;
  onSend: (question: string) => Promise<boolean>;
}) {
  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    setValue("");
    void onSend(trimmed).then((answered) => {
      if (!answered) setValue((cur) => (cur.trim() ? cur : trimmed));
    });
  };
  return (
    <div className="pt-2 flex items-center gap-1.5">
      <input
        type="text"
        // The question can come back here with no keystroke (a send that failed), so the box tells the page's
        // unsent-typing record itself (cross-exam round 21).
        data-unsent="kept"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        disabled={disabled}
        placeholder="Ask me anything about this draft…"
        className="flex-1 min-w-0 text-[11px] text-primary placeholder:text-muted bg-surface border border-default rounded-md px-2 py-1.5 focus:outline-none focus:border-ember-400/40 disabled:opacity-50"
      />
      <button
        type="button"
        onClick={submit}
        disabled={disabled || !value.trim()}
        aria-label="Send follow-up question"
        className="flex items-center justify-center w-7 h-7 rounded-md bg-ember-400 hover:bg-ember-500 disabled:opacity-30 disabled:cursor-not-allowed text-[#09090B] transition-colors"
      >
        <Send className="w-3 h-3" aria-hidden />
      </button>
    </div>
  );
}
