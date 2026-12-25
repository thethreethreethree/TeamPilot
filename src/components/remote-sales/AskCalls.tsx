"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { CitedAnswer, citedPlainText, type Citation } from "@/components/sales-coach/CitedAnswer";
import { CopyAnswer } from "@/components/sales-coach/CopyAnswer";
import { PromptLibrary } from "./PromptLibrary";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Ask the coach about a set of calls (revenue Phase 5; Gong Ask Anything on a deal or account, #14). The same Ask Coach
 * as Search and the library (/api/coach/remote/ask: up to 10 calls, every call opened through the asker's own access,
 * answers cite the lines they rest on). A deal or account passes its own calls, newest first; past 10, the newest 10 are
 * asked and the box says so.
 */
/**
 * `onDemand` (Engage plan E9; Gong F27.2): the company's on-demand agents, each a button that runs its saved instruction
 * over the same calls (/api/coach/remote/on-demand-agents, as the asker; the answer isn't saved). A failed list just
 * shows none — the Ask box still works.
 */
/**
 * `dealId` (Revenue R25a): a deal's box also gives the coach the deal's record — where it stands, its changes, logged
 * emails / messages / meetings, to-dos and the team's playbook notes (/api/coach/remote/ask `prospectId`). When the
 * server says the record wasn't included (it isn't open to this person), the answer says so. `accountId` (R25b): the
 * same with the account's record. Pass one or the other.
 */
/**
 * Notes (C-AI-29, Gong: add context to an Assistant prompt): the asker can add their own notes to the question — typed,
 * pasted (an email, a document) or read from a text file in the browser — up to 8000 characters. They go with each
 * question while they are there, never with an on-demand agent, and are not saved. A longer file is cut and said.
 */
export const NOTES_MAX = 8000;
export const NOTES_FILE_TYPES = ".txt,.md,.csv,text/plain,text/markdown,text/csv";
/**
 * `at` (C-AI-40, Gong Ask Anything's time window): when the calls carry their start time, a "Calls from" choice narrows
 * the question to the last 30 days, 90 days or 12 months. A call without a time is left out of a window, never guessed in.
 */
export const ASK_WINDOWS = [
  { days: 0, label: "All time" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
] as const;
export function inWindow<T extends { at?: string | null }>(calls: T[], days: number, now = Date.now()): T[] {
  if (!days) return calls;
  const from = now - days * 86_400_000;
  return calls.filter((c) => !!c.at && Date.parse(c.at) >= from);
}

export function AskCalls({ title, calls, starters = [], onDemand = false, dealId, accountId }: { title: string; calls: Array<{ sessionId: string; label: string | null; at?: string | null }>; starters?: string[]; onDemand?: boolean; dealId?: string; accountId?: string }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ text: string; citations: Citation[]; recordLeftOut?: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [agents, setAgents] = useState<Array<{ id: string; name: string; instruction: string; reference?: { name: string } | null }>>([]);
  const [ranAgent, setRanAgent] = useState<string | null>(null);
  // A failed agent list is said, not shown as "no agents" (2026-12-20).
  const [agentsFailed, setAgentsFailed] = useState(false);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  // Phase 22b (F13.11): what the last question asked — its calls and the coach's own words — so it can be saved.
  const [lastAsk, setLastAsk] = useState<{ question: string; sessionIds: string[]; text: string; citations: Citation[] } | null>(null);
  useEffect(() => {
    if (!onDemand) return;
    let live = true;
    fetch("/api/coach/remote/on-demand-agents", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { agents?: Array<{ id: string; name: string; instruction: string; reference?: { name: string } | null }> }) : null))
      .then((j) => {
        if (!live) return;
        if (Array.isArray(j?.agents)) setAgents(j.agents);
        else setAgentsFailed(true);
      })
      .catch(() => live && setAgentsFailed(true));
    return () => { live = false; };
  }, [onDemand, attempt]);
  const [win, setWin] = useState<number>(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [notesMsg, setNotesMsg] = useState<string | null>(null);
  const notesSent = notes.trim();
  const readNotesFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const text = await f.text();
      setNotes(text.slice(0, NOTES_MAX));
      setNotesMsg(text.length > NOTES_MAX ? `${f.name}: only the first ${NOTES_MAX} characters were kept.` : `Read ${f.name}.`);
    } catch {
      setNotesMsg(`Couldn't read ${f.name}.`);
    }
  };
  const all = [...new Map(calls.map((c) => [c.sessionId, c])).values()];
  const dated = all.some((c) => !!c.at);
  const unique = inWindow(all, dated ? win : 0);
  const asked = unique.slice(0, 10);
  // Engage plan E18: past 10 calls, the question can read up to 50 of them, 10 at a time, combined.
  const [deep, setDeep] = useState(false);
  const deepCalls = unique.slice(0, 50);
  if (all.length === 0) return null;
  const ask = async (question: string, agentId?: string) => {
    if (asked.length === 0 || (!agentId && question.trim().length < 3)) return;
    setBusy(true);
    setErr(null);
    setAnswer(null);
    setLastAsk(null);
    setRanAgent(agentId ? (agents.find((a) => a.id === agentId)?.name ?? null) : null);
    try {
      const askedIds = (deep && deepCalls.length > 10 ? deepCalls : asked).map((c) => c.sessionId);
      const r = agentId
        ? await fetch("/api/coach/remote/on-demand-agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run: agentId, sessionIds: asked.map((c) => c.sessionId) }) })
        : await fetch("/api/coach/remote/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: question.trim(), sessionIds: askedIds, ...(deep && deepCalls.length > 10 ? { deep: true } : {}), ...(dealId ? { prospectId: dealId } : accountId ? { accountId } : {}), ...(notesSent ? { notes: notesSent } : {}) }) });
      const j = (await r.json().catch(() => ({}))) as { answer?: string | null; citations?: Citation[]; error?: string; skipped?: number; recordIncluded?: boolean };
      if (!r.ok) setErr(j.error ?? "The coach couldn't answer.");
      // Deep (E18): calls that couldn't be opened are said, not silently dropped.
      else {
        setAnswer({ text: (j.answer ?? "The coach isn't answering on this account right now.") + (j.skipped ? `\n\n(${j.skipped} of the calls couldn't be opened and were left out.)` : ""), citations: j.citations ?? [], recordLeftOut: !agentId && !!(dealId || accountId) && j.recordIncluded === false });
        // Only a real coach answer to a question can be kept (not an agent run, not "isn't answering").
        if (!agentId && j.answer) setLastAsk({ question: question.trim(), sessionIds: askedIds, text: j.answer, citations: j.citations ?? [] });
      }
    } catch {
      setErr("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label={title}
      className="rounded-xl border border-default bg-base/40 p-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void ask(q);
      }}
    >
      <label className="block text-[11px] text-muted">
        <span className="inline-flex items-center gap-1"><Sparkles className="h-3 w-3 text-brand" aria-hidden /> {title}</span>
        {deep && unique.length > 10 ? ` (deep: ${deepCalls.length} of ${unique.length} calls, read 10 at a time)` : unique.length > asked.length ? ` (the ${asked.length} most recent of ${unique.length} calls)` : ` (${asked.length} call${asked.length === 1 ? "" : "s"})`}
        {dealId ? " and the deal's record" : accountId ? " and the account's record" : ""}
        {notesSent ? " and your notes" : ""}
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} placeholder="e.g. What did they say about budget?" className="mt-1 w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <button type="submit" disabled={busy || asked.length === 0 || q.trim().length < 3} className="rounded-lg border border-default px-3 py-1 text-xs text-secondary hover:text-primary disabled:opacity-50">
          {busy ? "Asking…" : "Ask"}
        </button>
        {starters.map((s) => (
          <button key={s} type="button" disabled={busy || asked.length === 0} onClick={() => { setQ(s); void ask(s); }} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
            {s}
          </button>
        ))}
      </div>
      {/* C-AI-15: ready-made prompts that turn these calls into sales content; picking one fills the box, never sends. */}
      {!busy && <PromptLibrary scope="calls" onPick={setQ} />}
      <div className="mt-1 text-[11px] text-secondary">
        <button type="button" disabled={busy} aria-expanded={notesOpen} onClick={() => setNotesOpen((o) => !o)} className="underline-offset-2 hover:text-primary hover:underline disabled:opacity-50">
          {notesOpen ? "Hide notes" : notesSent ? "Your notes (added)" : "Add notes"}
        </button>
        {notesOpen && (
          <div className="mt-1 space-y-1">
            <textarea aria-label="Your notes for this question" value={notes} maxLength={NOTES_MAX} disabled={busy} rows={4} onChange={(e) => { setNotes(e.currentTarget.value); setNotesMsg(null); }} placeholder="Paste an email, your notes or a document — the coach reads them with the calls." className="w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="cursor-pointer hover:text-primary">
                Load a text file
                <input type="file" accept={NOTES_FILE_TYPES} disabled={busy} className="sr-only" onChange={(e) => { void readNotesFile(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
              </label>
              {notes && <button type="button" disabled={busy} onClick={() => { setNotes(""); setNotesMsg(null); }} className="hover:text-primary">Remove notes</button>}
              <span className="text-muted">{notes.length}/{NOTES_MAX} · sent with each question, not saved{agents.length > 0 ? ", not given to agents" : ""}</span>
            </div>
            {notesMsg && <p role="status" className="text-muted">{notesMsg}</p>}
          </div>
        )}
      </div>
      {dated && (
        <label className="mt-1 flex items-center gap-1 text-[11px] text-secondary">
          Calls from
          <select value={win} disabled={busy} onChange={(e) => { setWin(Number(e.currentTarget.value)); setAnswer(null); setLastAsk(null); setErr(null); setDeep(false); }} className="rounded border border-default bg-surface px-1 py-0.5 text-[11px] text-primary">
            {ASK_WINDOWS.map((w) => <option key={w.days} value={w.days}>{w.label}</option>)}
          </select>
          {asked.length === 0 && <span className="text-amber-700 dark:text-amber-300">No calls in that time — pick a longer one.</span>}
        </label>
      )}
      {unique.length > 10 && (
        <label className="mt-1 flex items-center gap-1 text-[11px] text-secondary">
          <input type="checkbox" checked={deep} disabled={busy} onChange={(e) => setDeep(e.currentTarget.checked)} />
          Ask all {deepCalls.length} calls (deep{unique.length > 50 ? ", the newest 50" : ""}; slower, read 10 at a time)
        </label>
      )}
      {agents.length > 0 && (
        <div role="group" aria-label="On-demand agents" className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted">Your team&apos;s agents:</span>
          {agents.map((a) => (
            <button key={a.id} type="button" disabled={busy} title={a.reference ? `${a.instruction}\nReads: ${a.reference.name}` : a.instruction} onClick={() => void ask("", a.id)} className="rounded-full border border-brand/50 px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
              {a.name}
            </button>
          ))}
        </div>
      )}
      {agentsFailed && <LoadFailedLine onRetry={() => { setAgentsFailed(false); setAttempt((n) => n + 1); }} className="mt-1 text-[11px] text-muted">Couldn&apos;t load your team&apos;s agents.</LoadFailedLine>}
      {err && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{err}</p>}
      {answer && ranAgent && <p className="mt-1 text-[11px] text-muted">{ranAgent} · not saved</p>}
      {answer?.recordLeftOut && <p className="mt-1 text-[11px] text-muted">From the calls only: this {dealId ? "deal" : "account"}&apos;s record isn&apos;t open to you.</p>}
      {answer && <CitedAnswer text={answer.text} citations={answer.citations} labelFor={(c) => unique.find((x) => x.sessionId === c.sessionId)?.label ?? "call"} /* a deep answer cites calls past the newest 10 */ />}
      {answer && <CopyAnswer text={citedPlainText(answer.text, answer.citations, (c) => unique.find((x) => x.sessionId === c.sessionId)?.label ?? undefined)} />}
      {answer && lastAsk && !ranAgent && <SaveAsDocument key={lastAsk.text} ask={lastAsk} />}
    </form>
  );
}

/**
 * Save an Ask answer as a document (RSS Phase 22b, F13.11): a title (the question, editable) and the calls it was asked
 * about. The server opens every call as the saver before keeping it; the document is theirs alone, on Documents.
 */
function SaveAsDocument({ ask }: { ask: { question: string; sessionIds: string[]; text: string; citations: Citation[] } }) {
  const [title, setTitle] = useState(ask.question.slice(0, 120));
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [err, setErr] = useState<string | null>(null);
  // A save that got no answer and could not be found among the documents (round 36): Save waits while the title is the
  // one sent, so one more press cannot keep the answer twice. Compared with the box now, so a new title frees it.
  const [unsure, setUnsure] = useState<string | null>(null);
  const held = unsure !== null && title.trim() === unsure;
  const savingRef = useRef(false);
  if (state === "saved") {
    return (
      <p role="status" className="mt-1 text-[11px] text-secondary">
        Saved. <a href="/dashboard/remote-sales/documents" className="text-brand hover:underline">Open in Documents</a> to revise it.
      </p>
    );
  }
  // How many of the person's documents have this title and this answer as their first version, or null when the list
  // could not be read.
  const countSaved = async (t: string): Promise<number | null> => {
    try {
      const r = await fetch("/api/coach/remote/documents", { cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { documents?: Array<{ title: string; versions?: Array<{ version: number; content: string }> }> };
      if (!Array.isArray(j.documents)) return null;
      return j.documents.filter((d) => d.title.trim() === t && (d.versions ?? []).some((v) => v.version === 1 && v.content.trim() === ask.text.trim())).length;
    } catch {
      return null;
    }
  };
  const save = async () => {
    const t = title.trim();
    if (!t || held || savingRef.current) return;
    savingRef.current = true;
    setState("saving");
    setErr(null);
    try {
      const before = await countSaved(t);
      const r = await sendJson("/api/coach/remote/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: t, sessionIds: ask.sessionIds, content: ask.text, citations: ask.citations }) });
      const j = r.j as { error?: string };
      // No answer: the document may have been saved, and saving again keeps it twice (2026-12-24 sweep). The documents are
      // counted again: one more means it was saved; otherwise the title is held until it changes.
      if (r.unknown) {
        const after = before === null ? null : await countSaved(t);
        if (before !== null && after !== null && after > before) {
          setUnsure(null);
          setState("saved");
          return;
        }
        setUnsure(t);
        setErr(
          after !== null
            ? "The server did not answer, so the document may have been saved. Check Documents, then change the title to save it again."
            : "The server did not answer, so the document may have been saved, and your documents could not be checked. Change the title to save it again.",
        );
        setState("idle");
        return;
      }
      if (!r.ok) {
        setErr(j.error ?? "Couldn't save it — try again.");
        setState("idle");
      } else {
        setUnsure(null);
        setState("saved");
      }
    } catch {
      setErr("Couldn't reach the server.");
      setState("idle");
    } finally {
      savingRef.current = false;
    }
  };
  return (
    <div role="group" aria-label="Save as document" className="mt-1 flex flex-wrap items-center gap-1.5">
      <input aria-label="Document title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-default bg-surface px-2 py-1 text-[11px] text-primary" />
      <button type="button" disabled={state === "saving" || held || !title.trim()} onClick={() => void save()} className="rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
        {state === "saving" ? "Saving…" : "Save as document"}
      </button>
      {err && <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
    </div>
  );
}
