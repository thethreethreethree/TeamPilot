"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Maximize2, Minus, NotebookPen, Plus, Target } from "lucide-react";
import type { DebriefFeedback } from "@/lib/coach/remote/debrief";
import { useBusyLatch } from "@/lib/hooks/useSubmitLatch";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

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

export function MeetingDebrief({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<Res | "hidden" | "failed" | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(true);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  const latch = useBusyLatch();

  useEffect(() => {
    let live = true;
    setState(null);
    fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/debrief`, { cache: "no-store" })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 404 || r.status === 400 || r.status === 409) return setState("hidden");
        if (!r.ok) return setState("failed");
        setState((await r.json()) as Res);
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [sessionId, attempt]);

  if (state === "hidden") return null;

  const send = () =>
    latch.run(async () => {
      if (text.trim().length < 10) {
        setErr("Write a little more about how it went.");
        return;
      }
      setErr(null);
      try {
        const r = await fetch(`/api/coach/remote/${encodeURIComponent(sessionId)}/debrief`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: text.trim() }),
        });
        const j = (await r.json().catch(() => ({}))) as Partial<Res> & { error?: string };
        // The debrief may be saved even when the feedback isn't (the route says so): keep what the rep wrote on screen.
        if (j.debrief) setState({ debrief: j.debrief, feedback: j.feedback ?? null, isOwner: true });
        if (!r.ok) {
          setErr(j.error ?? "Couldn't get feedback. Try again.");
          return;
        }
        setEditing(false);
      } catch {
        setErr("Couldn't reach the server. Try again.");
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
                <button type="button" onClick={() => void send()} disabled={latch.busy || !text.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  {latch.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                  {latch.busy ? "Reading your call…" : "Get feedback"}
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
