"use client";

import { CopyAnswer, namedPlainText } from "@/components/sales-coach/CopyAnswer";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";
import { PromptLibrary } from "./PromptLibrary";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Ask across the Accounts list (C-AI-34; Gong's Assistant on Account Boards). One question over the accounts in view —
 * the list's own facts and each account's open deals — answered with [A#] references that open the account. Keyed by
 * scope (Mine / Team), so switching clears an answer about other accounts. Follow-ups are kept on this page only and
 * sent back with each question; nothing is stored (the pipeline Ask's rule). An answer that was lost, or that the route
 * says is already being worked on, holds that question until its run has had time to finish (usePaidRunHold, sweep
 * 2026-12-25): nothing is saved to read back, so one press pays for one answer. Other questions can still be asked.
 */
/** The ask-accounts route's maxDuration (src/app/api/coach/remote/ask-accounts/route.ts). */
const ASK_ACCOUNTS_MAX_S = 60;
type Citation = { ref: number; accountId: string; name: string };
type Turn = { question: string; answer: string; citations: Citation[]; accounts: number; capped: boolean; about?: string };
export const ACCOUNT_STARTERS = ["Which accounts are going quiet?", "Where is the biggest open money, and what's next on it?", "Which accounts have only one contact?"];

/** `ids` (C-AI-35): when filters are on, the accounts they leave on screen — the question is about those only. */
/** `waiting`: the list behind `ids` is reloading (a new search), so asking now would cover the accounts from before it. */
/** `about` (review round 61): the search and filters the accounts were picked by, said on a kept earlier answer. */
export function AskAccounts({ scope, ids, waiting = false, about }: { scope: "mine" | "team"; ids?: string[]; waiting?: boolean; about?: string }) {
  const idsKey = ids ? ids.join(",") : "";
  const router = useRouter();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<Turn[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // Bumped when the accounts in view change: an answer still in flight was about the old ones and is dropped
  // (review 2026-12-15), instead of landing in the cleared thread under the new filters.
  const genRef = useRef(0);
  // The conversation about the accounts shown before a filter or search changed them: kept below, read only, instead of
  // thrown away, because its answers were paid for and are saved nowhere (supervisor round 60). Follow-ups start fresh.
  // A second change adds to it rather than replacing it, so an older kept answer is not lost either.
  const [earlier, setEarlier] = useState<Turn[] | null>(null);
  const threadRef = useRef<Turn[]>([]);
  threadRef.current = thread;
  useEffect(() => {
    genRef.current += 1;
    const was = threadRef.current;
    if (was.length > 0) setEarlier((prev) => [...(prev ?? []), ...was]);
    setThread([]);
    setNote(null);
    setBusy(false);
  }, [scope, idsKey]);

  const askRun = usePaidRunHold(ASK_ACCOUNTS_MAX_S, `ask-accounts:${scope}`);
  const ask = async (question: string) => {
    const text = question.trim();
    if (text.length < 3 || busy || waiting || askRun.held(text)) return;
    setQ(text);
    setBusy(true);
    setNote(null);
    const gen = genRef.current;
    const askedAbout = about;
    try {
      const out = await askRun.send<{ answer?: string | null; suppressed?: boolean; citations?: Citation[]; accounts?: number; capped?: boolean; error?: string }>(text, () =>
        fetch("/api/coach/remote/ask-accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: text, scope, ...(ids ? { ids } : {}), history: thread.map((t) => ({ question: t.question, answer: t.answer })) }),
        }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (gen !== genRef.current) {
        // The accounts in view changed while this was answered (review round 61): the answer is about the accounts from
        // before, and paid for, so it joins the earlier conversation instead of being dropped with nothing said.
        if (out.kind === "answer" && !out.body.suppressed && out.body.answer) {
          const turn: Turn = { question: text, answer: out.body.answer, citations: out.body.citations ?? [], accounts: out.body.accounts ?? 0, capped: !!out.body.capped, about: askedAbout };
          setEarlier((prev) => [...(prev ?? []), turn]);
        } else if (out.kind === "refused") {
          // Cross-exam round 62: a refusal for the accounts from before is said, not dropped in silence.
          setNote(`The answer to “${text}” was not given: ${out.body?.error ?? "Couldn't get an answer."}`);
        } else {
          setNote(`The answer to “${text}” was not given: coaching answers are switched off for this account right now.`);
        }
        return;
      }
      if (out.kind === "refused") return setNote(out.body?.error ?? "Couldn't get an answer. Try again.");
      const j = out.body;
      if (j.suppressed || !j.answer) setNote("Coaching answers are switched off for this account right now.");
      else {
        setThread((t) => [...t, { question: text, answer: j.answer!, citations: j.citations ?? [], accounts: j.accounts ?? 0, capped: !!j.capped, about: askedAbout }]);
        // Only a box still holding the question asked is cleared: a follow-up typed while it answered stays (sweep 2026-12-25).
        setQ((v) => (v.trim() === text ? "" : v));
      }
    } finally {
      if (gen === genRef.current) setBusy(false);
    }
  };

  const parts = (t: Turn) => {
    const byRef = new Map(t.citations.map((c) => [c.ref, c]));
    return t.answer.split(/(\[A\d+\])/g).map((part, i) => {
      const m = /^\[A(\d+)\]$/.exec(part);
      const c = m ? byRef.get(Number(m[1])) : undefined;
      return c ? (
        <button key={i} type="button" onClick={() => router.push(`/dashboard/remote-sales/accounts/${c.accountId}`)} title={c.name} className="mx-0.5 rounded bg-brand/15 px-1 text-[11px] font-semibold text-brand hover:bg-brand/25">
          {c.name}
        </button>
      ) : (
        <span key={i}>{part}</span>
      );
    });
  };
  const last = thread[thread.length - 1];

  return (
    <section aria-label="Ask about these accounts" className="rounded-xl border border-default bg-surface p-3">
      <UnsavedResult shown={thread.length > 0 || !!earlier} />
      {earlier && (
        <details className="mb-3 rounded-lg border border-default p-2" open>
          <summary className="cursor-pointer text-[11px] text-secondary">Asked about the accounts shown before the list changed</summary>
          <ol className="mt-2 space-y-3" aria-label="Earlier conversation">
            {earlier.map((t, i) => (
              <li key={i} className="space-y-1">
                <p className="text-xs font-semibold text-primary">{t.question}</p>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-primary">{parts(t)}</p>
                <p className="text-[10px] text-secondary">Based on {t.accounts} {t.accounts === 1 ? "account" : "accounts"}{t.about ? `, ${t.about}` : ""}</p>
                <CopyAnswer text={namedPlainText(t.answer, "A", t.citations)} />
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => setEarlier(null)} className="mt-2 text-[11px] text-secondary hover:text-primary hover:underline">Put it away</button>
        </details>
      )}
      {thread.length > 0 && (
        <ol className="mb-3 space-y-3" aria-label="This conversation">
          {thread.map((t, i) => (
            <li key={i} className="space-y-1">
              <p className="text-xs font-semibold text-primary">{t.question}</p>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-primary">{parts(t)}</p>
              <CopyAnswer text={namedPlainText(t.answer, "A", t.citations)} />
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void ask(q); }} className="flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          maxLength={1000}
          placeholder={thread.length ? "Ask a follow-up…" : ids ? `Ask about the ${ids.length} filtered account${ids.length === 1 ? "" : "s"} — e.g. which ones are going quiet?` : "Ask about these accounts — e.g. which ones are going quiet?"}
          aria-label="Question about these accounts"
          className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary"
        />
        <button type="submit" disabled={busy || waiting || q.trim().length < 3 || askRun.held(q.trim())} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} Ask
        </button>
        {thread.length > 0 && !busy && (
          <button type="button" onClick={() => { setThread([]); setQ(""); setNote(null); }} className="text-[11px] text-secondary hover:text-primary hover:underline">
            New conversation
          </button>
        )}
      </form>
      {thread.length === 0 && !busy && !note && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ACCOUNT_STARTERS.map((s) => (
            <button key={s} type="button" disabled={waiting || askRun.held(s)} onClick={() => void ask(s)} className="rounded-full border border-default px-2.5 py-1 text-[11px] text-secondary hover:border-brand/60 disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
      )}
      {/* C-AI-54: account growth and prospecting prompts — picking one fills the box; the person presses Ask. */}
      {!busy && <PromptLibrary scope="accounts" onPick={(t) => { setQ(t); setNote(null); }} />}
      {busy && <p className="mt-2 text-xs text-muted">Reading the accounts…</p>}
      {!busy && Object.entries(askRun.holds).map(([text, hold]) => (
        <p key={text} role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{heldRunLine(hold, `The answer to “${text}”`, "asking it again stays off")}</p>
      ))}
      {!busy && askRun.freed && !askRun.held(askRun.freed) && <p role="alert" className="mt-2 text-xs text-secondary">{freedRunLine(`The answer to “${askRun.freed}”`)}</p>}
      {note && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-secondary">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden /> {note}
        </p>
      )}
      {last && (
        <p className="mt-2 text-[11px] text-muted">
          Based on {last.capped ? `the ${last.accounts} accounts with the most recent contact` : `${last.accounts} ${last.accounts === 1 ? "account" : "accounts"}`} — their deals, contacts and activity, not call transcripts. This conversation isn&apos;t saved.
        </p>
      )}
    </section>
  );
}
