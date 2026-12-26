"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import Modal from "@/components/ui/Modal";
import type { SseState } from "@/lib/hooks/useSseStream";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { sseRunAnswer } from "@/lib/http/sseRun";
import { CHAT_SUMMARIZE_MAX_S } from "@/lib/http/webRunWindows";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import type { ChatMessage, ChatTopic } from "@/lib/data/chats";

/** The summary's paid-run hold (usePaidRunHold), passed by the page so it outlives the modal. */
export type SummarizeRun = Pick<ReturnType<typeof usePaidRunHold>, "send" | "holds" | "freed">;

/**
 * SummarizeModal — streams the System's read of a chat topic via
 * /api/chat/summarize, then offers the user the choice to post it
 * back into the conversation (as a `kind="summary"` message that the
 * MessageRow renders distinctly).
 *
 * Per §3.3, the summary is explicitly framed in the prompt as "the
 * System's read — confirm or correct." The post-back is opt-in, never
 * automatic — the System doesn't get to commit its own reading to the
 * record without a human deciding.
 *
 * Extracted from the chat detail page during the B2 refactor.
 *
 * The summary is never saved until it is posted, and it runs when the modal opens (sweep 2026-12-26). A lost answer (no
 * answer, a stream cut off, a gateway's page) or the route's busy answer holds it until that run has had time to finish,
 * so it is not paid for twice. The page passes `run`, its own hold keyed by topic, so closing and opening the modal
 * again inside that window shows the held line instead of paying again. Closing the modal while it streams stops the
 * stream, which the route sees and gives its claim back.
 */
export function SummarizeModal({
  topic,
  messages,
  onClose,
  onPost,
  onCheck,
  run: pageRun,
}: {
  topic: ChatTopic;
  messages: ChatMessage[];
  onClose: () => void;
  // "unsure": it may have posted (no answer, and the thread could not be read). Post stays off so it is not posted twice.
  onPost: (text: string) => void | "unsure" | Promise<void | "unsure">;
  // Reads the thread again after an "unsure" post, from inside the modal, so checking never throws the summary away
  // (cross-exam round 31: closing to look discarded it, and getting it back meant a new AI run). "posted" closes it.
  onCheck?: () => Promise<"posted" | "not-posted" | "unsure">;
  run?: SummarizeRun;
}) {
  const ownRun = usePaidRunHold(CHAT_SUMMARIZE_MAX_S, "chat-summarize");
  const summaryRun = pageRun ?? ownRun;
  const runKey = `summarize:${topic.id}`;
  const hold = summaryRun.holds[runKey];
  const [status, setStatus] = useState<SseState>({ state: "idle", text: "" });
  const abortRef = useRef<AbortController | null>(null);
  // The Post button disables only on !ready (content-based), which does not
  // flip on click — so without a latch a double-click posts TWO summary
  // messages. Gate synchronously; keep a `posting` state for the button.
  const [posting, setPosting] = useState(false);
  const [mayHavePosted, setMayHavePosted] = useState(false);
  const postingRef = useRef(false);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  // Escape, the backdrop and Discard wait while the post or the check is out: closing then threw the summary away, and a
  // failed post had nothing left to post again but a new AI run (2026-12-25).
  const checkingRef = useRef(false);
  // Said when closing is refused, so the key or click that did nothing is explained (supervisor round 34).
  const [waitNote, setWaitNote] = useState(false);
  const close = () => {
    if (postingRef.current || checkingRef.current) {
      setWaitNote(true);
      return;
    }
    onClose();
  };
  const handleCheck = async () => {
    if (!onCheck || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    // A note from an earlier refused close belongs to that wait, not this one (supervisor round 35).
    setWaitNote(false);
    setCheckNote(null);
    try {
      const found = await onCheck();
      if (found === "not-posted") {
        setMayHavePosted(false);
        setCheckNote("It is not in the thread, so it was not posted. Post it when you are ready.");
      } else if (found === "unsure") {
        setCheckNote("The thread still could not be read. Try again in a moment.");
      }
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };
  const handlePost = async () => {
    if (postingRef.current) return;
    postingRef.current = true;
    setPosting(true);
    setWaitNote(false);
    try {
      // The parent handles its own success/error (closes on success, keeps
      // the modal open + toasts on failure); awaiting lets us re-enable for
      // a retry if it stayed open.
      setCheckNote(null);
      if ((await onPost(status.text.trim())) === "unsure") setMayHavePosted(true);
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };
  const payload = useMemo(
    () => ({
      topic: { title: topic.title, description: topic.description },
      messages: messages
        .filter((m) => m.kind === "message" && m.body)
        .map((m) => ({
          author: m.authorName,
          content: m.body ?? "",
          createdAt: m.createdAt,
        })),
    }),
    [topic, messages]
  );

  const send = summaryRun.send;
  const summarize = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let text = "";
    setStatus({ state: "streaming", text: "" });
    const out = await send<{ suppressed?: boolean; reason?: string; error?: string }>(runKey, async () => {
      try {
        const res = await fetch("/api/chat/summarize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        return await sseRunAnswer(res, {
          delta: (t) => {
            text += t;
            setStatus({ state: "streaming", text });
          },
        });
      } catch (err) {
        // Closed by the person: the stream is stopped, and the route gives its claim back when it sees that. Nothing is
        // held for it, and there is no one left to tell.
        if (controller.signal.aborted) return new Response(JSON.stringify({ error: "Stopped." }), { status: 499 });
        throw err;
      }
    });
    if (abortRef.current === controller) abortRef.current = null;
    if (controller.signal.aborted) return;
    // Lost or already being written: the held line says so. Part of a summary is not the summary, so it is not shown.
    if (out.kind === "skipped" || out.kind === "held") {
      setStatus({ state: "idle", text: "" });
      return;
    }
    if (out.kind === "refused") {
      setStatus({ state: "error", text, error: out.body?.error ?? "Couldn't generate a summary." });
      return;
    }
    setStatus(out.body.suppressed ? { state: "suppressed", text, reason: out.body.reason ?? "Guidance is suppressed." } : { state: "done", text });
  }, [send, runKey, payload]);

  useEffect(() => {
    void summarize();
    return () => abortRef.current?.abort();
    // Intentionally only on mount — the user opened this expecting an
    // immediate read; re-running would surprise mid-stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const streaming = status.state === "streaming";
  const suppressed = status.state === "suppressed";
  const errored = status.state === "error";
  const ready = status.state === "done" && status.text.trim().length > 0;

  return (
    <Modal open onClose={close} title="Summarize the conversation" size="xl">
      <div className="space-y-3">
        {/* Cross-exam round 59: a finished summary is saved nowhere until it is posted, which closes the modal. */}
        <UnsavedResult shown={ready} />
        <p className="text-xs text-muted leading-relaxed">
          What follows is the System&apos;s read — confirm, correct, or
          replace it. Posting it back to the conversation puts it on the
          record as the team&apos;s current understanding (§3.3).
        </p>
        <div className="bg-arc-400/5 border border-arc-400/30 rounded-lg px-3 py-2 text-sm text-primary whitespace-pre-wrap min-h-[6rem]">
          {status.text || (streaming ? "…" : "(waiting)")}
          {streaming && (
            <span className="cursor-blink ml-0.5" aria-hidden="true" />
          )}
        </div>
        {suppressed && (
          <p className="text-[10px] text-accent-text">
            Guidance suppressed (§3.4 control window): {"reason" in status ? status.reason : ""}
          </p>
        )}
        {errored && (
          <p role="alert" className="text-[10px] text-red-400">
            {"error" in status ? status.error : "Stream failed."}
          </p>
        )}
        {hold && !streaming && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            {heldRunLine(hold, "The summary", "it is not asked for again")}
          </p>
        )}
        {summaryRun.freed === runKey && !hold && !streaming && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
            {freedRunLine("The summary")}{" "}
            <button type="button" onClick={() => void summarize()} className="font-semibold underline">
              Summarize again
            </button>
          </p>
        )}
        {mayHavePosted && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
              The server did not answer, so the summary may have posted. Check the thread before posting it again.
            </p>
            {onCheck && (
              <button
                type="button"
                onClick={() => void handleCheck()}
                disabled={checking}
                className="text-xs font-medium text-arc-400 hover:underline disabled:opacity-50"
              >
                {checking ? "Checking…" : "Check the thread again"}
              </button>
            )}
          </div>
        )}
        {waitNote && (posting || checking) && (
          <p role="status" className="text-xs text-secondary">
            {posting ? "Posting the summary. It can be closed once that is done." : "Checking the thread. It can be closed once that is done."}
          </p>
        )}
        {checkNote && (
          <p role="status" className="text-xs text-secondary">
            {checkNote}
          </p>
        )}
        <div className="flex items-center justify-between pt-2">
          <p className="text-[10px] text-secondary italic">
            Streamed via DeepSeek through the brain layer.
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={close}
              disabled={posting || checking}
              className="text-xs text-muted hover:text-primary px-3 py-2 disabled:opacity-40"
            >
              Discard
            </button>
            <button
              onClick={() => void handlePost()}
              disabled={!ready || posting || mayHavePosted}
              className="flex items-center gap-2 bg-arc-400 hover:bg-arc-500 disabled:opacity-40 disabled:cursor-not-allowed text-navy-900 font-semibold px-4 py-2 rounded-lg transition-colors text-xs"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              Post to conversation
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
