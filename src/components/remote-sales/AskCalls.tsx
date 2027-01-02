"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { CitedAnswer, citedPlainText, type Citation } from "@/components/sales-coach/CitedAnswer";
import { CopyAnswer } from "@/components/sales-coach/CopyAnswer";
import { PromptLibrary } from "./PromptLibrary";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { answerMayHaveLanded, sendJson } from "@/lib/http/fetchJson";
import StillRunningLine from "@/components/ui/StillRunningLine";
import { BUSY_RUN_LINE, busyRunSentence, comesBackSentence, lostRunEndsAt, lostVerdict, markLost, startLostRun, stoppedRunLine, type LostRead, type LostRun } from "@/lib/http/lostAnswer";
import { keepRun, readHold, runOfHold } from "@/lib/http/heldRunStore";
import { answerIn, askSearchTerm, findLostChat, savedFor, type SavedQuestion } from "@/lib/coach/remote/askLost";
import { madeSincePress } from "@/lib/http/madeSincePress";
import { UnsavedResult } from "@/components/system/UnsavedResult";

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
 * same with the account's record. Pass one or the other. `contactId` (C-AI-36, Gong builder 4): the same with the
 * contact's record (their deals and role, and what was logged with them). Pass one of the three.
 */
/**
 * A lost answer (Gong builder 4): no answer, or a gateway's with no sentence, may mean the coach is still answering or
 * has already saved one. The question is held — Ask and its starter stay off for it — and the asker's saved questions are
 * read back: a new one with this question shows its answer; a read that fails holds it behind a Try again that only
 * reads; nothing new before the route's two minutes are up holds it behind Check again; nothing new after that frees it.
 * The route's own claim answers a second press of the same question while it is answered with `building`, held the same
 * way. A deep answer is never saved, so it cannot be read back: it is held until the two minutes are up.
 */
/** The Ask route's maxDuration (src/app/api/coach/remote/ask/route.ts). */
const ASK_MAX_S = 120;
/**
 * An on-demand agent run whose answer was lost, or that the route's claim says is already running (sweep 2026-12-25), is
 * held the same way as a deep Ask: its answer is never saved, so there is nothing to read back, and THAT agent's button
 * stays off until the route's minute plus the margin (lostRunEndsAt) has passed since the press. Then it is freed and
 * said. Other agents and the Ask box are not held.
 */
const AGENT_MAX_S = 60;
type LostAsk = { q: string; askedIds: string[]; deep: boolean; before: Set<string> | null; run: LostRun; hold: "failed" | "running"; busy: string | null; agent: { id: string; name: string } | null };
/**
 * Held runs kept in this tab (review round 49), so a reload inside a hold pays for nothing more. An agent's run saves
 * nothing, so its hold is only its end: kept whatever its phase, and held again on opening. A question is kept when its
 * answer is not saved (deep) or when the platform stopped it (a stopped run saved nothing, so the saved questions read
 * on the next press are the ones a new answer is told apart from); asking it again reads instead of paying. The keys
 * follow the server's claim keys (askRunKey, agentRunKey): the agent and the calls; the question, the calls, deep and
 * the record. A question's key leaves out the notes, so it is never narrower than the server's.
 */
const AGENT_HOLD_SCOPE = "ask-calls-agent";
const ASK_HOLD_SCOPE = "ask-calls";
const callsKey = (ids: string[]) => [...new Set(ids)].sort().join(",");
const agentHoldKey = (agentId: string, ids: string[]) => `${agentId}|${callsKey(ids)}`;
const lostKey = (l: Pick<LostAsk, "q" | "agent">) => (l.agent ? `agent ${l.agent.id}` : `ask ${l.q}`);
export const agentLostRunning = (name: string) => `${name} did not answer and may still be running, so its button stays off until that run has had time to finish, and nothing is run twice.`;
/** The platform stopped the run (504/408): held until the server lets go of it (review round 48). */
export const agentLostStopped = (name: string) => stoppedRunLine(name, "its button stays off");
export const agentBusy = (name: string) => `${name} is already running on these calls, so its button stays off until that run has had time to finish, and nothing is run twice.`;
export const agentLostNone = (name: string) => `${name} did not answer, and its run has had time to finish without saving anything, so you can run it again.`;
export const ASK_LOST_UNREAD = "The coach did not answer, so it may have answered and saved it. Use Try again to read your saved questions before asking again, so it is not asked twice.";
export const ASK_LOST_RUNNING = "The coach has not answered yet, so it may still be answering. Use Check again in a minute to read your saved questions before asking again, so it is not asked twice.";
/** The platform stopped the answer's run (504/408): held until the server lets go of it (review round 48). */
export const ASK_LOST_STOPPED = stoppedRunLine("The coach's answer", "asking this question again stays off");
export const ASK_LOST_DEEP = "The coach has not answered yet, and a deep answer is not saved, so it cannot be read back. Check again after two minutes, then ask it again.";
export const ASK_LOST_NONE = "The coach did not answer, and no answer was saved. Your question is still in the box: ask it again when you are ready.";
export const ASK_LOST_NONE_ELSEWHERE = "The coach did not answer, and no answer was saved. Ask it again when you are ready.";
export const ASK_FOUND_UNCLEAR = "A saved answer to this question is shown below, but it may be an earlier one, because your saved questions could not be read when you asked.";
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

export function AskCalls({ title, calls, starters = [], onDemand = false, dealId, accountId, contactId }: { title: string; calls: Array<{ sessionId: string; label: string | null; at?: string | null }>; starters?: string[]; onDemand?: boolean; dealId?: string; accountId?: string; contactId?: string }) {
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
  // Whether the answer on screen was a deep one, which the server never saves (review round 59 follow-up).
  // A deep answer is never saved; a plain one is unsaved when the route says its save failed or names no chat (review round 61).
  const [answerUnsaved, setAnswerUnsaved] = useState(false);
  const deepCalls = unique.slice(0, 50);
  const recordWord = dealId ? "deal" : accountId ? "account" : contactId ? "contact" : null;
  const [lost, setLost] = useState<LostAsk[]>([]);
  const lostRef = useRef<LostAsk[]>([]);
  const putLost = (next: LostAsk[]) => {
    lostRef.current = next;
    setLost(next);
  };
  // The timers that free a held agent once its run has had time to finish; cleared when the box goes away.
  const agentTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = agentTimers.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);
  const recordKey = dealId ? `deal:${dealId}` : accountId ? `account:${accountId}` : contactId ? `contact:${contactId}` : null;
  const askHoldKey = (question: string, ids: string[], deepAsk: boolean) => JSON.stringify([question.trim(), callsKey(ids), deepAsk, recordKey]);
  // Agents held before a reload are held again once the agents are listed (review round 49).
  const askedCalls = callsKey(asked.map((c) => c.sessionId));
  useEffect(() => {
    const ids = askedCalls ? askedCalls.split(",") : [];
    for (const a of agents) {
      if (lostRef.current.some((l) => l.agent?.id === a.id)) continue;
      const kept = readHold(AGENT_HOLD_SCOPE, agentHoldKey(a.id, ids));
      if (!kept) continue;
      const entry: LostAsk = { q: "", askedIds: ids, deep: false, before: null, run: runOfHold(kept), hold: "running", busy: kept.busy ? BUSY_RUN_LINE : null, agent: { id: a.id, name: a.name } };
      putLost([...lostRef.current, entry]);
      void settle(entry);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settle and putLost read the holds from their ref
  }, [agents, askedCalls]);
  // An agent press still waiting for its first answer, so a double press cannot send it twice.
  const agentPressing = useRef(new Set<string>());
  const qRef = useRef("");
  useEffect(() => {
    qRef.current = q;
  }, [q]);
  const [notice, setNotice] = useState<string | null>(null);
  // The asker's saved questions with this question's words, or null when the read failed.
  const readSaved = useCallback(async (question: string): Promise<SavedQuestion[] | null> => {
    const term = askSearchTerm(question);
    if (term.length < 2) return [];
    try {
      const r = await fetch(`/api/coach/remote/ask?recent=1&q=${encodeURIComponent(term)}`, { cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { available?: boolean; chats?: SavedQuestion[] } | null;
      return j?.available && Array.isArray(j.chats) ? j.chats : null;
    } catch {
      return null;
    }
  }, []);
  // One saved question's turns (the saved questions on its first call, with their turns), or null when the read failed.
  const readTurns = useCallback(async (chat: SavedQuestion): Promise<Array<{ role: "user" | "coach"; content: string; citations?: Citation[] }> | null> => {
    try {
      const r = await fetch(`/api/coach/remote/ask?sessionId=${encodeURIComponent(chat.sessionIds[0]!)}`, { cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { available?: boolean; chats?: Array<{ id: string; turns?: Array<{ role: "user" | "coach"; content: string; citations?: Citation[] }> }> } | null;
      if (!j?.available) return null;
      const found = (j.chats ?? []).find((c) => c.id === chat.id);
      return found ? (found.turns ?? []) : null;
    } catch {
      return null;
    }
  }, []);
  // Settle one held question with a read of the saved questions (a deep one has nothing saved to read).
  const settle = async (entry: LostAsk) => {
    let read: LostRead = "none";
    let shown: { text: string; citations: Citation[]; sessionIds: string[]; unclear: boolean } | null = null;
    if (!entry.deep && !entry.agent) {
      const chats = await readSaved(entry.q);
      const found = chats ? findLostChat(entry.q, entry.askedIds, entry.before, chats) : null;
      const turns = found ? await readTurns(found.chat) : null;
      const reply = turns ? answerIn(turns, entry.q) : null;
      read = chats === null || (found && turns === null) ? "failed" : reply && found && !found.unclear ? "new" : "none";
      if (reply && found) shown = { text: reply.content, citations: reply.citations ?? [], sessionIds: found.chat.sessionIds, unclear: found.unclear };
    }
    const v = lostVerdict(read, entry.run);
    const held = v === "failed" || v === "running";
    if (entry.agent) keepRun(AGENT_HOLD_SCOPE, agentHoldKey(entry.agent.id, entry.askedIds), held ? entry.run : null, entry.busy != null);
    else keepRun(ASK_HOLD_SCOPE, askHoldKey(entry.q, entry.askedIds, entry.deep), held && (entry.deep || entry.run.timedOut) ? entry.run : null, entry.busy != null);
    const rest = lostRef.current.filter((l) => lostKey(l) !== lostKey(entry));
    if (shown) {
      setAnswer({ text: shown.text, citations: shown.citations });
      setAnswerUnsaved(false);
      setLastAsk({ question: entry.q, sessionIds: shown.sessionIds, text: shown.text, citations: shown.citations });
      setRanAgent(null);
      setNotice(shown.unclear ? ASK_FOUND_UNCLEAR : null);
    }
    if (v === "failed" || v === "running") putLost([...rest, { ...entry, hold: v }]);
    else putLost(rest);
    if (entry.agent && v === "running") {
      // Nothing to read for an agent: free it when the run has had time to finish, from the press.
      const key = lostKey(entry);
      clearTimeout(agentTimers.current.get(key));
      const wait = Math.max(0, lostRunEndsAt(entry.run) - Date.now()) + 250;
      agentTimers.current.set(key, setTimeout(() => {
        agentTimers.current.delete(key);
        const held = lostRef.current.find((l) => lostKey(l) === key);
        if (held) void settle(held);
      }, wait));
    }
    if (v === "none" && !shown) setErr(entry.agent ? agentLostNone(entry.agent.name) : qRef.current.trim() === entry.q ? ASK_LOST_NONE : ASK_LOST_NONE_ELSEWHERE);
    else if (v !== "none") setErr(null);
    // Resolves while a hold is still on screen, so its line can say the read found nothing new or failed again.
  };
  const isHeld = (text: string) => lost.some((l) => !l.agent && l.q === text.trim());
  const agentHeld = (id: string) => lost.some((l) => l.agent?.id === id);
  if (all.length === 0) return null;
  const ask = async (question: string, agentId?: string) => {
    if (asked.length === 0 || (!agentId && question.trim().length < 3)) return;
    if (!agentId) return askCoachOnce(question.trim());
    return runAgentOnce(agentId);
  };
  // An on-demand agent run (sweep 2026-12-25): a lost answer or the route's busy answer holds this agent's button until
  // the run has had time to finish, so one press pays for one run. A refusal with a sentence is said and frees it.
  const runAgentOnce = async (agentId: string) => {
    if (agentPressing.current.has(agentId) || lostRef.current.some((l) => l.agent?.id === agentId)) return;
    agentPressing.current.add(agentId);
    const name = agents.find((a) => a.id === agentId)?.name ?? "This agent";
    const askedIds = asked.map((c) => c.sessionId);
    setBusy(true);
    setErr(null);
    setNotice(null);
    setAnswer(null);
    setLastAsk(null);
    setAnswerUnsaved(false);
    setRanAgent(name);
    const run = startLostRun(AGENT_MAX_S);
    try {
      let res: Response | null = null;
      type AgentAnswer = { answer?: string | null; citations?: Citation[]; error?: string; building?: boolean };
      let j: AgentAnswer | null = null;
      try {
        res = await fetch("/api/coach/remote/on-demand-agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run: agentId, sessionIds: askedIds }) });
        j = (await res.json().catch(() => null)) as AgentAnswer | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) {
        const entry: LostAsk = { q: "", askedIds, deep: false, before: null, run: busyLine ? run : markLost(run, res?.status ?? null), hold: "running", busy: busyLine, agent: { id: agentId, name } };
        putLost([...lostRef.current.filter((l) => lostKey(l) !== lostKey(entry)), entry]);
        await settle(entry);
        return;
      }
      if (!res.ok || !j) return setErr(j?.error ?? "The coach couldn't answer.");
      setAnswer({ text: j.answer ?? "The coach isn't answering on this account right now.", citations: j.citations ?? [] });
      // Only a real answer is paid for and saved nowhere (supervisor round 63): a switched-off reply holds nothing.
      setAnswerUnsaved(!!j.answer);
    } finally {
      agentPressing.current.delete(agentId);
      setBusy(false);
    }
  };
  // A question to the coach (not an agent): held while its answer may still land, so one press pays for one answer.
  const askCoachOnce = async (question: string) => {
    if (lostRef.current.some((l) => !l.agent && l.q === question)) return;
    const deepAsk = deep && deepCalls.length > 10;
    const askedIds = (deepAsk ? deepCalls : asked).map((c) => c.sessionId);
    setBusy(true);
    setErr(null);
    setNotice(null);
    setAnswer(null);
    setLastAsk(null);
    setRanAgent(null);
    const run = startLostRun(ASK_MAX_S);
    try {
      // The saved questions with these words before the press, so a lost answer's own copy can be told apart.
      const saved = deepAsk ? null : await readSaved(question);
      const before = saved ? savedFor(question, saved) : null;
      // This question's run kept from before a reload (review round 49): read, never pay.
      const kept = readHold(ASK_HOLD_SCOPE, askHoldKey(question, askedIds, deepAsk));
      if (kept) {
        const entry: LostAsk = { q: question, askedIds, deep: deepAsk, before, run: runOfHold(kept), hold: "running", busy: kept.busy ? BUSY_RUN_LINE : null, agent: null };
        putLost([...lostRef.current.filter((l) => lostKey(l) !== lostKey(entry)), entry]);
        await settle(entry);
        return;
      }
      let res: Response | null = null;
      type AskAnswer = { answer?: string | null; citations?: Citation[]; error?: string; skipped?: number; recordIncluded?: boolean; building?: boolean; saved?: boolean; chatId?: string | null; sessionIds?: unknown; recordOnly?: boolean };
      let j: AskAnswer | null = null;
      try {
        res = await fetch("/api/coach/remote/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, sessionIds: askedIds, ...(deepAsk ? { deep: true } : {}), ...(dealId ? { prospectId: dealId } : accountId ? { accountId } : contactId ? { contactId } : {}), ...(notesSent ? { notes: notesSent } : {}) }) });
        j = (await res.json().catch(() => null)) as AskAnswer | null;
      } catch {
        res = null;
      }
      const busyLine = res ? busyRunSentence(res.status, j) : null;
      if (!res || (res.ok && !j) || (!res.ok && answerMayHaveLanded(res.status, j)) || busyLine) {
        const entry: LostAsk = { q: question, askedIds, deep: deepAsk, before, run: busyLine ? run : markLost(run, res?.status ?? null), hold: "running", busy: busyLine, agent: null };
        putLost([...lostRef.current.filter((l) => lostKey(l) !== lostKey(entry)), entry]);
        await settle(entry);
        return;
      }
      if (!res.ok || !j) return setErr(j?.error ?? "The coach couldn't answer.");
      // Deep (E18): calls that couldn't be opened are said, not silently dropped.
      // A switched-off reply is not a paid answer, so it is not marked (supervisor round 62).
      // saved: true (the canned no-transcript line, no AI run) is never marked; a server without the flag marks a
      // missing chat (cross-exam round 62).
      // A deep Ask the server answered as a regular one (erased calls left 10 or fewer) comes back saved, with a chat.
      setAnswerUnsaved(!!j.answer && ((deepAsk && !j.chatId) || j.saved === false || (j.saved !== true && !j.chatId)));
      // The calls the coach read: an erased call is left out (review round 72), so saving the answer lists only those.
      // Every call erased, answered from the deal's, account's or contact's record alone (cross-exam round 73): no call
      // was read, and an answer with no calls can't be kept as a document.
      const fromRecord = j.recordOnly === true;
      const readIds = fromRecord ? [] : Array.isArray(j.sessionIds) && j.sessionIds.length > 0 && j.sessionIds.every((x): x is string => typeof x === "string") ? j.sessionIds : askedIds;
      const erasedOut = askedIds.length - readIds.length;
      setAnswer({ text: (j.answer ?? "The coach isn't answering on this account right now.") + (j.skipped ? `\n\n(${j.skipped} of the calls couldn't be opened and were left out.)` : "") + (j.answer && fromRecord ? `\n\n(${askedIds.length === 1 ? "The call was" : `All ${askedIds.length} calls were`} erased at a customer's request, so this answer is from the ${recordWord ? `${recordWord}'s ` : ""}record alone.)` : j.answer && erasedOut > 0 ? `\n\n(${erasedOut} of the calls ${erasedOut === 1 ? "was" : "were"} erased at a customer's request and left out.)` : ""), citations: j.citations ?? [], recordLeftOut: !!recordWord && j.recordIncluded === false });
      // Only a real coach answer to a question can be kept (not an agent run, not "isn't answering").
      if (j.answer && !fromRecord) setLastAsk({ question, sessionIds: readIds, text: j.answer, citations: j.citations ?? [] });
      else if (fromRecord) setLastAsk(null);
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
        {recordWord ? ` and the ${recordWord}'s record` : ""}
        {notesSent ? " and your notes" : ""}
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} placeholder="e.g. What did they say about budget?" className="mt-1 w-full rounded-lg border border-default bg-surface px-2 py-1.5 text-xs text-primary" />
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <button type="submit" disabled={busy || asked.length === 0 || q.trim().length < 3 || isHeld(q)} className="rounded-lg border border-default px-3 py-1 text-xs text-secondary hover:text-primary disabled:opacity-50">
          {busy ? "Asking…" : "Ask"}
        </button>
        {starters.map((s) => (
          <button key={s} type="button" disabled={busy || asked.length === 0 || isHeld(s)} onClick={() => { setQ(s); void ask(s); }} className="rounded-full border border-default px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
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
            <button key={a.id} type="button" disabled={busy || agentHeld(a.id)} title={a.reference ? `${a.instruction}\nReads: ${a.reference.name}` : a.instruction} onClick={() => void ask("", a.id)} className="rounded-full border border-brand/50 px-2 py-0.5 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
              {a.name}
            </button>
          ))}
        </div>
      )}
      {agentsFailed && <LoadFailedLine onRetry={() => { setAgentsFailed(false); setAttempt((n) => n + 1); }} className="mt-1 text-[11px] text-muted">Couldn&apos;t load your team&apos;s agents.</LoadFailedLine>}
      {err && <p role="alert" className="mt-1 text-amber-700 dark:text-amber-300">{err}</p>}
      {!busy && lost.map((l) =>
        l.agent ? (
          <p key={lostKey(l)} role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{l.busy ? agentBusy(l.agent.name) : l.run.timedOut ? `${agentLostStopped(l.agent.name)} ${comesBackSentence(lostRunEndsAt(l.run))}` : agentLostRunning(l.agent.name)}</p>
        ) : l.hold === "failed" ? (
          <LoadFailedLine key={lostKey(l)} onRetry={() => settle(l)} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{ASK_LOST_UNREAD}</LoadFailedLine>
        ) : (
          <StillRunningLine key={lostKey(l)} onCheck={() => settle(l)} className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{l.busy ?? (l.run.timedOut ? `${ASK_LOST_STOPPED} ${comesBackSentence(lostRunEndsAt(l.run))}` : l.deep ? ASK_LOST_DEEP : ASK_LOST_RUNNING)}</StillRunningLine>
        ),
      )}
      {notice && <p role="status" className="mt-1 text-[11px] text-muted">{notice}</p>}
      {/* An agent's answer and a deep answer are saved nowhere, so the page waits for them before an update or a
          sign-out redirect (review round 59 follow-up); a plain Ask is saved and read back. */}
      <UnsavedResult shown={!!answer && answerUnsaved} />
      {answer && ranAgent && answerUnsaved && <p className="mt-1 text-[11px] text-muted">{ranAgent} · not saved</p>}
      {answer?.recordLeftOut && <p className="mt-1 text-[11px] text-muted">From the calls only: this {recordWord}&apos;s record isn&apos;t open to you.</p>}
      {answer && <CitedAnswer text={answer.text} citations={answer.citations} labelFor={(c) => unique.find((x) => x.sessionId === c.sessionId)?.label ?? "call"} /* a deep answer cites calls past the newest 10 */ />}
      {answer && <CopyAnswer text={citedPlainText(answer.text, answer.citations, (c) => unique.find((x) => x.sessionId === c.sessionId)?.label ?? undefined)} />}
      {answer && lastAsk && !ranAgent && <SaveAsDocument key={lastAsk.text} ask={lastAsk} onSaved={() => setAnswerUnsaved(false)} />}
    </form>
  );
}

/**
 * Save an Ask answer as a document (RSS Phase 22b, F13.11): a title (the question, editable) and the calls it was asked
 * about. The server opens every call as the saver before keeping it; the document is theirs alone, on Documents.
 */
function SaveAsDocument({ ask, onSaved }: { ask: { question: string; sessionIds: string[]; text: string; citations: Citation[] }; onSaved?: () => void }) {
  const [title, setTitle] = useState(ask.question.slice(0, 120));
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [err, setErr] = useState<string | null>(null);
  // A save that got no answer and could not be found among the documents (round 36): while the title is the one sent,
  // the button reads "Save again anyway" when the documents were read and do not show it, and waits behind a Try again
  // that only reads when they could not be read, so one press cannot keep the answer twice by accident and the same
  // title can still be saved (sweep 2026-12-25: the only way out was to change the title). `before`: matching documents
  // before the press, or null when that list could not be read; then a match's creation time decides it. `read`:
  // "absent" (read, not there), "older" (read, the match was made before the press), "unclear" (read, a match whose time
  // cannot be told), "failed" (the read failed).
  type Unsure = { title: string; read: "absent" | "older" | "unclear" | "failed"; before: number | null; pressedAt: number };
  const [unsure, setUnsure] = useState<Unsure | null>(null);
  const held = unsure !== null && title.trim() === unsure.title;
  const shut = held && unsure?.read === "failed";
  const savingRef = useRef(false);
  // Kept as a document, the answer is no longer saved nowhere, so the page stops holding the update (cross-exam round 62).
  useEffect(() => {
    if (state === "saved") onSaved?.();
  }, [state, onSaved]);
  if (state === "saved") {
    return (
      <p role="status" className="mt-1 text-[11px] text-secondary">
        Saved. <a href="/dashboard/remote-sales/documents" className="text-brand hover:underline">Open in Documents</a> to revise it.
      </p>
    );
  }
  // The person's documents with this title and this answer as their first version, or null when the list could not be
  // read.
  const findSaved = async (t: string): Promise<Array<{ createdAt?: string | null }> | null> => {
    try {
      const r = await fetch("/api/coach/remote/documents", { cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { documents?: Array<{ title: string; createdAt?: string | null; versions?: Array<{ version: number; content: string }> }> };
      if (!Array.isArray(j.documents)) return null;
      return j.documents.filter((d) => d.title.trim() === t && (d.versions ?? []).some((v) => v.version === 1 && v.content.trim() === ask.text.trim()));
    } catch {
      return null;
    }
  };
  // After no answer, and from Try again: the documents are read again. One more match means it was saved.
  const settle = async (t: string, before: number | null, pressedAt: number) => {
    const read = await findSaved(t);
    if (read === null) return setUnsure({ title: t, read: "failed", before, pressedAt });
    if (before !== null) {
      if (read.length > before) {
        setUnsure(null);
        return setState("saved");
      }
      return setUnsure({ title: t, read: "absent", before, pressedAt });
    }
    if (read.length === 0) return setUnsure({ title: t, read: "absent", before, pressedAt });
    const since = read.map((d) => madeSincePress(d.createdAt, pressedAt));
    if (since.some((x) => x === true)) {
      setUnsure(null);
      return setState("saved");
    }
    setUnsure({ title: t, read: since.every((x) => x === false) ? "older" : "unclear", before, pressedAt });
  };
  const save = async () => {
    const t = title.trim();
    if (!t || shut || savingRef.current) return;
    savingRef.current = true;
    setState("saving");
    setErr(null);
    try {
      const found = await findSaved(t);
      const before = found === null ? null : found.length;
      const pressedAt = Date.now();
      const r = await sendJson("/api/coach/remote/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: t, sessionIds: ask.sessionIds, content: ask.text, citations: ask.citations }) });
      const j = r.j as { error?: string };
      // No answer: the document may have been saved, and saving again keeps it twice (2026-12-24 sweep). The documents are
      // read again to settle it.
      if (r.unknown) {
        await settle(t, before, pressedAt);
        setState((s) => (s === "saved" ? s : "idle"));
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
      <button type="button" disabled={state === "saving" || shut || !title.trim()} onClick={() => void save()} className="rounded-lg border border-default px-2 py-1 text-[11px] text-secondary hover:text-primary disabled:opacity-50">
        {state === "saving" ? "Saving…" : held && !shut ? "Save again anyway" : "Save as document"}
      </button>
      {err && <p role="alert" className="w-full text-[11px] text-amber-700 dark:text-amber-300">{err}</p>}
      {held && unsure && state !== "saving" && (unsure.read === "failed" ? (
        <LoadFailedLine onRetry={() => settle(unsure.title, unsure.before, unsure.pressedAt)} className="w-full text-[11px] text-amber-700 dark:text-amber-300">
          The server did not answer, so the document may have been saved, and your documents could not be read again. Save waits until Try again reads them, so it is not kept twice.
        </LoadFailedLine>
      ) : (
        <p role="status" className="w-full text-[11px] text-amber-700 dark:text-amber-300">
          {unsure.read === "absent"
            ? "The server did not answer, and your documents read again do not show this one, so it was probably not saved. Press Save again anyway to save it."
            : unsure.read === "older"
              ? "The server did not answer. Your documents read again have one with this title and answer, but it was saved before this press, so this press probably did not save it. Press Save again anyway to save it."
              : "The server did not answer. Your documents read again have one with this title and answer, but the list from before could not be read, so it may be this save or an earlier one. Check Documents; Save again anyway keeps another."}
        </p>
      ))}
    </div>
  );
}
