"use client";

import { useState } from "react";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

// No answer, or a gateway page with no sentence. practice-ask stores nothing (practice-ask/route.ts), so there is nothing
// to read back: the answer simply did not come back, and the question stays in the box (sweep 2026-12-26).
const ASK_NO_ANSWER = "The server did not answer, so no answer came back; your question is still here to ask again.";

/**
 * "Ask the coach about this practice" — the follow-up chat under a role-play review (RSS Phase 7, Gong F17.8). The
 * practice transcript stays in the rep's browser (role-play is ephemeral by design); each question sends it with the
 * earlier questions and answers. Nothing is saved.
 */
type Msg = { role: "rep" | "prospect"; text: string };

export function PracticeFollowUp({ messages, focus, reviewSummary }: { messages: Msg[]; focus: string | null; reviewSummary: string }) {
  const [q, setQ] = useState("");
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ask = async () => {
    const question = q.trim();
    if (question.length < 3 || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/coach/remote/practice-ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The last 10 turns (review 2026-12-20): the route takes at most 10, so the 12th question was always refused.
        body: JSON.stringify({ messages, focus: focus ?? undefined, reviewSummary: reviewSummary || undefined, history: history.slice(-10), question }),
      });
      const j = (await r.json().catch(() => ({}))) as { answer?: string | null; error?: string };
      if (!r.ok) return setErr(answerMayHaveLanded(r.status, j) ? ASK_NO_ANSWER : j.error ?? "The coach couldn't answer.");
      setHistory((h) => [...h, { q: question, a: j.answer ?? "The coach isn't answering on this account right now." }]);
      // Only a box still holding the question asked is cleared: a follow-up typed while the coach answered stays.
      setQ((cur) => (cur.trim() === question ? "" : cur));
    } catch {
      setErr(ASK_NO_ANSWER);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-default bg-surface p-4 space-y-2" aria-label="Ask about this practice">
      <p className="text-[10px] uppercase tracking-wide text-muted">Ask the coach about this practice</p>
      {history.map((h, i) => (
        <div key={i} className="space-y-1 text-xs">
          <p className="font-semibold text-primary">You: {h.q}</p>
          <p className="whitespace-pre-wrap text-secondary leading-relaxed">{h.a}</p>
        </div>
      ))}
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void ask();
          }}
          maxLength={2000}
          placeholder="e.g. What should I have said when they asked about price?"
          aria-label="Question for the coach"
          className="min-w-0 flex-1 rounded-lg border border-default bg-base px-3 py-2 text-xs text-primary"
        />
        <button type="button" onClick={() => void ask()} disabled={busy || q.trim().length < 3} className="rounded-lg border border-default px-3 text-xs text-secondary hover:text-primary disabled:opacity-50">
          {busy ? "…" : "Ask"}
        </button>
      </div>
      {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
    </section>
  );
}
