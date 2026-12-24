"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Loader2, MessageCircle, Send } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { LearningHint } from "@/components/learning/LearningHint";
import type {
  CoachAnalysisRequest,
  CoachAnalysisResponse,
  CoachContextPayload,
  CoachFollowUpResponse,
} from "@/lib/coach/v5/types";
import { errorText } from "@/lib/http/errorText";
import { isSignedOut, namingSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * ReviewSentMessageModal — Coach v5.0 retrospective coaching surface.
 *
 * Spec: docs/COACH_PROMPT_DESIGN.md §1.5.
 *
 * Opens when the user clicks "Review with Coach" on one of their own
 * sent messages (from the Encouragement System indicator). The Coach
 * reads the message AS IT SITS in the conversation — with any messages
 * that came after — and teaches retrospectively. The user can't accept
 * a rewrite (the message is already out), but they get the lesson, which
 * is the growth contract Coach exists to serve.
 *
 * The flow:
 *  1. Modal opens with the sent message displayed at the top
 *  2. Coach analyzes in mode "review_sent"
 *  3. Shows whyContext + whySentence + named principle (no accept button —
 *     teaching only)
 *  4. Conversation starters are clickable; free-form input available
 *  5. User can ask follow-ups indefinitely, then close
 */

type Turn =
  | { role: "user"; content: string }
  | { role: "coach"; content: string; failed?: true };

// Said under a follow-up the Coach could not answer: the question itself leaves the thread and goes back in the box, so
// asking again neither shows it twice nor sends the failed exchange as part of the conversation (cross-exam round 18).
// Once a later question is answered, the notes left by earlier unanswered ones ("Your sign-in has ended…") have done
// their job, and kept above the answer they read like a current notice (supervisor round 22).
const withoutFailed = (turns: Turn[]): Turn[] => turns.filter((t) => !(t.role === "coach" && t.failed));
const NOT_ANSWERED = "Your question is back in the box to ask again.";
// Asking again cannot work until the person has signed in, so a signed-out answer says that instead (supervisor round 21).
const NOT_ANSWERED_SIGNED_OUT = `${SIGNED_OUT} Your question is back in the box to ask once you have.`;
// When the box already holds other words (the person's own, or something typed since), the question does not go back over
// them, so the note says only what is true (supervisor round 25).
const NOT_ANSWERED_KEPT = "Your question did not get an answer: ask it again. The box keeps what you had typed.";
const NOT_ANSWERED_SIGNED_OUT_KEPT = `${SIGNED_OUT} Ask your question again once you have; the box keeps what you had typed.`;

type PanelState =
  | { kind: "loading" }
  | { kind: "ready"; analysis: CoachAnalysisResponse; turns: Turn[]; followingUp: boolean; latestStarters: string[] }
  | { kind: "error"; message: string }
  // The §3.4 baseline pause: it lasts the control period, so a Try again cannot help (supervisor round 26).
  | { kind: "paused" };

export function ReviewSentMessageModal({
  sentMessage,
  contextPayload,
  onClose,
}: {
  sentMessage: string;
  contextPayload: CoachContextPayload;
  onClose: () => void;
}) {
  const [state, setState] = useState<PanelState>({ kind: "loading" });
  // The follow-up box lives here so a suggested question the Coach could not answer goes back into it too (supervisor
  // round 20): before, only a typed question came back, and a tapped one left the box empty under "back in the box".
  const [ask, setAsk] = useState("");
  // The review analyzes once per sent message (round 24), so a failed analysis needs its own way to run again: before, it
  // stayed failed until the review was closed and opened again (supervisor round 25).
  const [analysisTry, setAnalysisTry] = useState(0);
  // A different message (an edit reaching the open review through the page poll) shows loading at once: the old analysis
  // and its thread stayed on screen while the new one ran, and a follow-up asked there was written over it (cross-exam
  // round 25). Adjusted during render, React's pattern for state that follows a prop.
  const [shownFor, setShownFor] = useState(sentMessage);
  if (shownFor !== sentMessage) {
    setShownFor(sentMessage);
    setState({ kind: "loading" });
  }
  const retryAnalysis = () => {
    setState({ kind: "loading" });
    setAnalysisTry((n) => n + 1);
  };
  // What the box holds when a follow-up fails decides what its note may promise (supervisor round 25).
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  });
  const askQuestion = (q: string) =>
    void sendFollowUp(q).then((answered) => {
      if (!answered) setAsk((cur) => (cur.trim() ? cur : q));
    });

  // The chat page builds contextPayload afresh on every render, and it re-renders on its 5-second refresh. Keyed on the
  // payload, the analysis re-ran (a paid call, and a Coach memory event) every refresh and wiped the follow-up thread
  // (supervisor round 24). The analysis now runs once per reviewed message; the payload is read from a ref, kept current
  // by the effect below (effects run in order, so the analysis sees this render's payload).
  const payloadRef = useRef(contextPayload);
  useEffect(() => {
    payloadRef.current = contextPayload;
  });
  // Each analysis gets a number: a follow-up asked under an earlier one does not land in a newer thread.
  const analysisGenRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    analysisGenRef.current += 1;

    const request: CoachAnalysisRequest = {
      mode: "review_sent",
      draft: sentMessage,
      contextType: "chat_message",
      contextPayload: payloadRef.current,
    };

    void (async () => {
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
        if (data.suppressed) {
          setState({ kind: "paused" });
          return;
        }
        if (!data.response) {
          setState({ kind: "error", message: "Coach unavailable" });
          return;
        }
        setState({
          kind: "ready",
          analysis: data.response,
          turns: [],
          followingUp: false,
          latestStarters: data.response.conversationStarters,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({
          kind: "error",
          message: errorText(err, "Coach call failed"),
        });
      }
    })();

    return () => controller.abort();
  }, [sentMessage, analysisTry]);

  // Resolves true when the Coach answered, false when it did not (the box puts the question back: ReviewInput).
  const sendFollowUp = async (userQuestion: string): Promise<boolean> => {
    if (state.kind !== "ready") return false;
    const question = userQuestion.trim();
    if (!question) return false;
    const backInBox = () => {
      const cur = askRef.current.trim();
      return !cur || cur === question;
    };

    const userTurn: Turn = { role: "user", content: question };
    const turnsWithUser = [...state.turns, userTurn];
    setState({ ...state, turns: turnsWithUser, followingUp: true });
    const gen = analysisGenRef.current;
    const superseded = () => analysisGenRef.current !== gen;

    try {
      const res = await fetch("/api/coach/v5/followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draft: sentMessage,
          contextType: "chat_message",
          contextPayload: payloadRef.current,
          priorTurns: turnsWithUser.filter((t) => !(t.role === "coach" && t.failed)).map((t) => ({ role: t.role, content: t.content })),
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
        setState((curr) =>
          curr.kind === "ready"
            ? { ...curr, turns: [...withoutFailed(curr.turns.filter((t) => t !== userTurn)), errorTurn], followingUp: false }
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
        setState((curr) =>
          curr.kind === "ready"
            ? {
                ...curr,
                turns: [
                  ...withoutFailed(turnsWithUser),
                  {
                    role: "coach",
                    content: "Coach is in §3.4 control window — guidance temporarily suppressed.",
                  },
                ],
                followingUp: false,
              }
            : curr
        );
        return true;
      }

      const coachTurn: Turn = { role: "coach", content: data.response.reply };
      setState((curr) =>
        curr.kind === "ready"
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
        curr.kind === "ready"
          ? { ...curr, turns: [...withoutFailed(curr.turns.filter((t) => t !== userTurn)), errorTurn], followingUp: false }
          : curr
      );
      return false;
    }
  };

  return (
    <Modal open onClose={onClose} title="Reviewing with Coach" size="lg">
      <div className="space-y-3">
        {/* The sent message — pinned at the top so the user knows what
            the Coach is reading. Quoted treatment to signal "this is
            what you wrote." */}
        <LearningHint
          as="block"
          category="Chat · Coach Review"
          title="The message Coach is reading"
          whatItIs="The message you already sent, pinned here so you can see exactly what Coach is reviewing — read in the context of whatever came after it."
          why="You can't rewrite a sent message, and that's the point. Retrospective review is where the durable lesson lives — the growth contract Coach exists to serve, without any pressure to have gotten it right."
          how="Reread it as your reader received it, then take in what Coach noticed. This is reflection, not correction."
          principle="The message is gone; the lesson isn't. Review is where sent words become next time's skill."
        >
        <div className="rounded-lg bg-surface border border-default p-3">
          <p className="text-[10px] uppercase tracking-widest font-mono text-muted mb-1">
            What you sent
          </p>
          <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap break-words italic">
            &ldquo;{sentMessage}&rdquo;
          </p>
        </div>
        </LearningHint>

        {state.kind === "loading" && (
          <div className="flex items-center gap-2 text-[11px] text-muted uppercase tracking-widest font-mono">
            <Loader2 className="w-3 h-3 text-brand/60 animate-spin" aria-hidden />
            Sitting with what you wrote…
          </div>
        )}

        {state.kind === "error" && (
          // The shared line (supervisor round 26): signed out or owing the code, it also offers the way back in a new
          // tab, as every other retry line in the app does. Try again sets the review loading, so this line goes.
          // The box itself is the alert (LoadFailedLine renders role="alert"), so there is no silent wrapper around it.
          <LoadFailedLine
            onRetry={retryAnalysis}
            className="rounded-lg border border-red-500/20 bg-red-500/[0.04] px-3 py-2 text-xs text-red-300/80"
          >
            {state.message}
          </LoadFailedLine>
        )}

        {state.kind === "paused" && (
          <p role="status" className="rounded-lg border border-default px-3 py-2 text-xs text-muted">
            Coach guidance is paused while the System learns your team&apos;s baseline.
          </p>
        )}

        {state.kind === "ready" && (
          <>
            {state.analysis.affirmation && (
              <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 p-2.5">
                <p className="text-xs text-primary leading-relaxed">
                  {state.analysis.affirmation}
                </p>
              </div>
            )}

            {state.analysis.improvement && (
              <>
                <div className="rounded-lg bg-ember-400/10 border border-ember-400/30 p-2.5 space-y-2">
                  <p className="text-[10px] uppercase tracking-widest font-mono text-brand">
                    Here&apos;s what I&apos;m seeing
                  </p>
                  <p className="text-xs text-primary leading-relaxed">
                    {state.analysis.improvement.whyContext}
                  </p>
                </div>

                <LearningHint
                  as="block"
                  category="Chat · Coach Review"
                  title="What to try next time"
                  whatItIs="A version Coach would have suggested, with the reason it reads better and the principle behind it — offered as a lesson, not a rewrite, since the message is already out."
                  why="There's no accept button here on purpose. The value isn't fixing this message; it's carrying the pattern into the next one. Teaching, not undo."
                  how="Compare it against what you sent and notice the specific move that changed. Ask a follow-up if the reasoning isn't clear yet."
                  principle="You improve on the next message, not the last one."
                >
                <div className="rounded-lg bg-surface border border-default p-2.5 space-y-2">
                  <p className="text-[10px] uppercase tracking-widest font-mono text-brand">
                    Next time you might try
                  </p>
                  <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">
                    {state.analysis.improvement.suggestedRevision}
                  </p>
                  <p className="text-[11px] text-secondary leading-relaxed border-l-2 border-ember-400/40 pl-2 italic">
                    {state.analysis.improvement.whySentence}
                  </p>
                  <p className="text-[10px] text-muted font-mono uppercase tracking-wider">
                    {state.analysis.improvement.principleCited.name}
                    {" — "}
                    {state.analysis.improvement.principleCited.book}
                    {state.analysis.improvement.secondaryPrinciple && (
                      <>
                        {" + "}
                        {state.analysis.improvement.secondaryPrinciple.name}
                      </>
                    )}
                  </p>
                </div>
                </LearningHint>
              </>
            )}

            {state.turns.length > 0 && (
              <div className="pt-2 border-t border-ember-400/15 space-y-2">
                {state.turns.map((turn, i) =>
                  turn.role === "user" ? (
                    <div key={i} className="flex items-start gap-2 pl-4">
                      <MessageCircle className="w-3 h-3 text-muted mt-0.5 flex-shrink-0" aria-hidden />
                      <p className="text-[11px] text-muted leading-relaxed italic flex-1 break-words">
                        {turn.content}
                      </p>
                    </div>
                  ) : (
                    <div key={i} className="flex items-start gap-2">
                      <BookOpen className="w-3 h-3 text-brand mt-0.5 flex-shrink-0" aria-hidden />
                      <p className="text-xs text-primary leading-relaxed flex-1 whitespace-pre-wrap break-words">
                        {turn.content}
                      </p>
                    </div>
                  )
                )}
                {state.followingUp && (
                  <div className="flex items-center gap-2 text-[10px] text-muted uppercase tracking-widest font-mono">
                    <Loader2 className="w-3 h-3 text-brand/60 animate-spin" aria-hidden />
                    Coach is thinking…
                  </div>
                )}
              </div>
            )}

            {!state.followingUp && state.latestStarters.length > 0 && (
              <LearningHint
                as="block"
                category="Chat · Coach Review"
                title="Ask Coach a follow-up"
                whatItIs="Suggested questions about this review — tap one to explore the lesson further. They refresh as the conversation goes."
                why="A retrospective is only worth as much as what you take from it. These make it cheap to dig into the 'why' instead of nodding and moving on."
                how="Tap a suggestion or type your own below. Coach stays anchored to the message you're reviewing."
                principle="Reflection compounds only when you interrogate it."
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

            <LearningHint
              as="block"
              category="Chat · Coach Review"
              title="Ask about this message"
              whatItIs="A free-form input to ask Coach anything about the message you sent and how it landed."
              why="Your real question about a past message is usually more specific than any canned prompt. Asking it is how the review becomes yours."
              how="Type and press Enter (Shift+Enter for a newline). Coach answers in the thread above."
              principle="The honest question after the fact is where the growth is."
            >
            <ReviewInput
              disabled={state.followingUp}
              value={ask}
            onChange={setAsk}
            onSend={sendFollowUp}
            />
            </LearningHint>
          </>
        )}

        <div className="pt-2 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-muted hover:text-secondary px-2 py-1"
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ReviewInput({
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
  // A question the Coach did not answer comes back into the box (founder 2026-12-24): an empty box also let a sign-in
  // that ended take the page with it.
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
        placeholder="Ask me anything about this message…"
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
