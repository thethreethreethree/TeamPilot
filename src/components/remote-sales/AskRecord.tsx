"use client";

import { useState } from "react";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";
import { CopyAnswer } from "@/components/sales-coach/CopyAnswer";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Ask about a person, a deal or an account with no calls (C-AI-36, 2026-12-26). Each page's Ask reads its calls, so with
 * none there was no Ask at all, though the record holds plenty: a person's deals, role and what was logged with them; a
 * deal's stage, changes, logged emails and meetings and to-dos; an account's deals and their activity. This asks about
 * that record alone (the Ask route with `contactId`, `prospectId` or `accountId` and no calls): read as this viewer,
 * answered in words with dates and no line numbers, and never saved. An answer that was
 * lost, or that the route says is already being worked on, holds that question until its run has had time to finish
 * (usePaidRunHold): nothing is saved to read back, so one press pays for one answer. Other questions can still be asked.
 */
/** The Ask route's maxDuration (src/app/api/coach/remote/ask/route.ts). */
export const ASK_MAX_S = 120;
type Turn = { question: string; answer: string };
export type AskRecordSubject = { kind: "contact" | "deal" | "account"; id: string; name: string };
/** The Ask route's body key for each kind. */
const BODY_KEY = { contact: "contactId", deal: "prospectId", account: "accountId" } as const;
/** The line under the title: what this kind's record holds. */
export function recordReads(s: AskRecordSubject): string {
  if (s.kind === "contact") return `No calls with ${s.name} yet, so this reads their record only: the deals they are on, their role and what was logged with them.`;
  if (s.kind === "deal") return `No calls on ${s.name} yet, so this reads the deal's record only: where it stands, its changes, what was logged with it and its to-dos.`;
  return `No calls with ${s.name} yet, so this reads the account's record only: its deals, where each stands, their changes and what was logged with them.`;
}
export function recordStarters(s: AskRecordSubject): string[] {
  if (s.kind === "contact") return [`Where do ${s.name}'s deals stand, and what is the next step?`, `When did we last hear from ${s.name}, and how?`, `What is ${s.name}'s role on each deal?`];
  if (s.kind === "deal") return ["Where does this deal stand, and what is the next step?", "What changed on this deal recently?", "What is still to do on this deal?"];
  return ["Where do this account's deals stand?", "When did we last hear from this account, and how?", "Which deal here needs attention first?"];
}

export function AskRecord({ subject }: { subject: AskRecordSubject }) {
  const { name } = subject;
  const whose = subject.kind === "contact" ? `${name}'s` : `this ${subject.kind}'s`;
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const askRun = usePaidRunHold(ASK_MAX_S, `ask-record:${subject.kind}:${subject.id}`);
  const starters = recordStarters(subject);

  const ask = async (question: string) => {
    const text = question.trim();
    if (text.length < 3 || busy || askRun.held(text)) return;
    setQ(text);
    setBusy(true);
    setNote(null);
    try {
      const out = await askRun.send<{ answer?: string | null; suppressed?: boolean; error?: string }>(text, () =>
        fetch("/api/coach/remote/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: text, [BODY_KEY[subject.kind]]: subject.id }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return setNote(out.body?.error ?? "Couldn't get an answer. Try again.");
      const j = out.body;
      if (j.suppressed || !j.answer) return setNote("Coaching answers are switched off for this account right now.");
      setTurns((t) => [...t, { question: text, answer: j.answer! }]);
      // Only a box still holding the question asked is cleared: one typed while it answered stays.
      setQ((v) => (v.trim() === text ? "" : v));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={`Ask about ${name}`} className="rounded-xl border border-default bg-surface p-4">
      <UnsavedResult shown={turns.length > 0} />
      <h3 className="text-sm font-semibold text-primary">Ask about {name}</h3>
      <p className="mt-1 text-[11px] text-muted">{recordReads(subject)} Answers aren&apos;t saved.</p>
      {turns.length > 0 && (
        <ol className="mt-3 space-y-3" aria-label="Answers">
          {turns.map((t, i) => (
            <li key={i} className="space-y-1">
              <p className="text-xs font-semibold text-primary">{t.question}</p>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-primary">{t.answer}</p>
              <CopyAnswer text={t.answer} />
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void ask(q); }} className="mt-3 flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.currentTarget.value)} maxLength={2000} placeholder={`Ask about ${whose} record`} aria-label={`Question about ${name}`} className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
        <button type="submit" disabled={busy || q.trim().length < 3 || askRun.held(q.trim())} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} Ask
        </button>
      </form>
      {turns.length === 0 && !busy && !note && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {starters.map((s) => (
            <button key={s} type="button" disabled={askRun.held(s)} onClick={() => void ask(s)} className="rounded-full border border-default px-2.5 py-1 text-[11px] text-secondary hover:border-brand/60 disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
      )}
      {busy && <p className="mt-2 text-xs text-muted">Reading {whose} record…</p>}
      {!busy && Object.entries(askRun.holds).map(([text, hold]) => (
        <p key={text} role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{heldRunLine(hold, `The answer to “${text}”`, "asking it again stays off")}</p>
      ))}
      {!busy && askRun.freed && !askRun.held(askRun.freed) && <p role="alert" className="mt-2 text-xs text-secondary">{freedRunLine(`The answer to “${askRun.freed}”`)}</p>}
      {note && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-secondary">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden /> {note}
        </p>
      )}
    </section>
  );
}
