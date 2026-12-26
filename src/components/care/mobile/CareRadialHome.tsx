"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CARE_PREFER_DESKTOP_KEY } from "@/components/care/mobile/MobileHomeRedirect";
import {
  Sparkles,
  AlignLeft,
  GraduationCap,
  Brain,
  ListPlus,
  MessageSquare,
  Home,
  Settings,
  Loader2,
  ChevronUp,
  ChevronDown,
  Wrench,
  X,
  Layers,
} from "lucide-react";
import RcdMobileSheet from "@/components/care/mobile/RcdMobileSheet";
import { isSignedOut, SIGNED_OUT } from "@/lib/http/signedOut";
import { readUnconfirmedReply, markUnconfirmedReply, clearUnconfirmedReply } from "@/lib/care/unconfirmedReply";
import { readKeptReplyDraft, keepReplyDraft } from "@/lib/care/keptReplyDraft";
import { madeSincePress } from "@/lib/http/madeSincePress";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";
import { CARE_TOOL_MAX_S } from "@/lib/http/webRunWindows";

// The reply typed on the phone, kept for its own conversation (founder 2026-12-24: a stray tap, a sign-in or a switch to
// the desktop view must not wipe what was typed). The same per-conversation store the desktop inbox uses, so a reply
// started here is there when the desktop opens the conversation, and the other way round. The phone has no note mode,
// so a desktop internal note is never brought back here (Send would post it to the customer) and never overwritten.
function keptPhoneReply(conversationId: string): string {
  const kept = readKeptReplyDraft(conversationId);
  return kept && !kept.note ? kept.text : "";
}
function keepPhoneReply(conversationId: string, text: string) {
  if (readKeptReplyDraft(conversationId)?.note) return;
  keepReplyDraft(conversationId, text, false);
}

/**
 * Mobile C.A.R.E — radial home (founder mockup 2026-07-25).
 *
 * Founder-locked spec: ① responsive web in this app, ② the ring tools call the
 * SAME backend routes as desktop (A21/A31 — one engine, not a parallel shell),
 * ③ swiping up/down on the center cycles the CONVERSATION LIST, ④ read + the five
 * tools + reply/handoff; heavier controls stay on desktop. "A 5-year-old can use it."
 *
 * Interaction (founder): the CENTER "Conversations" is tapped FIRST; that unlocks
 * the surrounding ring. Swipe up/down on the center to move through conversations.
 *
 * Governance: Layer-4 surface over the existing Layer-1/2 engine. It composes with
 * the real inbox + tool routes rather than reimplementing them (A31: a pretty shell
 * that doesn't reach the backend "does not exist"). The AI honesty/handoff rules are
 * untouched — this only changes presentation (§3.3 guide, don't overtake preserved).
 */

type Conv = {
  id: string;
  subject: string | null;
  customerName: string | null;
  lastMessagePreview?: string | null;
  status?: string | null;
  priority?: string | null;
};

type ToolKey = "copilot" | "summarize" | "coach" | "dissect" | "task";

// Ring = the three most-used tools (founder 2026-07-25). Dissect + Spawn Task moved
// into the top-left "More tools" wrench menu below to declutter the ring.
const TOOLS: {
  key: ToolKey;
  label: string;
  Icon: typeof Sparkles;
  pos: string;
}[] = [
  { key: "copilot", label: "Co-Pilot", Icon: Sparkles, pos: "top-0 left-1/2 -translate-x-1/2" },
  { key: "summarize", label: "Summarize", Icon: AlignLeft, pos: "top-[42%] left-0 -translate-y-1/2" },
  { key: "coach", label: "Ask Coach", Icon: GraduationCap, pos: "top-[42%] right-0 -translate-y-1/2" },
];
const MORE_TOOLS: { key: ToolKey; label: string; Icon: typeof Sparkles }[] = [
  { key: "dissect", label: "Dissect", Icon: Brain },
  { key: "task", label: "Spawn Task", Icon: ListPlus },
];

// Each tool → its existing route + the field to read from the JSON response. Robust
// to shape differences: we render the first meaningful string the route returns.
// "task" is intentionally NOT handled here — handleTool special-cases it and redirects to the conversation
// page (the spawn flow needs full conversation context that a one-shot POST can't provide; §3.4 honesty). So
// toolRequest only maps the four one-shot POST tools; excluding "task" keeps the switch exhaustive + honest and
// removes a dead, wrong `/api/tasks/spawn` mapping that was never reached.
export function toolRequest(tool: Exclude<ToolKey, "task">, convId: string): { url: string; body?: unknown } {
  const base = `/api/care/agent/conversations/${convId}`;
  switch (tool) {
    case "summarize":
      return { url: `${base}/summarize`, body: {} };
    case "dissect":
      return { url: `${base}/dissect`, body: {} };
    case "coach":
      // ask-coach requires draft.min(1) — an empty draft 400s (this mobile stub was never
      // runtime-exercised). Mobile is one-tap with no draft input, so ask a sensible default
      // coaching question about the current thread; "ask" mode treats the draft as the user's question.
      return { url: `${base}/ask-coach`, body: { draft: "How should I handle this conversation?", mode: "ask" } };
    case "copilot":
      return { url: `${base}/co-pilot`, body: {} };
  }
}

/** What pickResultText says when the answer has no text it can show: not an answer, so it is not marked as one. */
export const RESULT_FALLBACK = "Done. Open this conversation on desktop for the full result.";

export function pickResultText(data: unknown): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    // Verified keys: summarize → {summary}, dissect → {dissect:{...}} (0193 audit).
    for (const k of ["summary", "response", "dissect", "draft", "text", "message"]) {
      const v = d[k];
      if (typeof v === "string" && v.trim()) return v;
      if (v && typeof v === "object") {
        const inner = v as Record<string, unknown>;
        // dissect/coach objects — surface the first human-readable field.
        for (const ik of [
          "suggestedRevision",
          "summary",
          "read",
          "diagnosis",
          "headline",
          "text",
          "classification",
        ]) {
          if (typeof inner[ik] === "string" && (inner[ik] as string).trim())
            return inner[ik] as string;
        }
      }
    }
  }
  return RESULT_FALLBACK;
}

// A reply whose answer was lost (sweep 2026-12-26): it may have reached the customer, so the conversation is read again
// before Send is offered a second time. Found → sent; read and absent → Send again anyway; the read failed → Send waits
// behind a Try again that only reads. ("Couldn't reach the server" was untrue when the request got there.)
const SEND_LANDED = "The server did not answer, but the conversation shows this reply, so it was sent.";
const SEND_ABSENT =
  "The server did not answer, and the conversation does not show this reply, so it was probably not sent. Tap Send again anyway to send it.";
const SEND_UNREAD =
  "The server did not answer, so this reply may have been sent, and the conversation could not be read. Use Try again to read it before sending again, so it is not sent twice.";
// Co-pilot and Ask Coach save nothing: a lost answer is a reply that did not come back.
// The held and freed lines name the run as the desktop's panels do.
const TOOL_NOUN: Partial<Record<ToolKey, string>> = { summarize: "The summary", dissect: "The dissection" };
const AI_NO_ANSWER = "The server did not answer, so no reply came back.";

/**
 * Whether the conversation shows these words from an agent, written since the press (madeSincePress allows for the two
 * clocks disagreeing). "failed" when the read did not work, so nothing is ever said about a read that did not happen.
 */
async function readSent(conversationId: string, words: string, pressedAt: number): Promise<"sent" | "absent" | "failed"> {
  try {
    const res = await fetch(`/api/care/agent/conversations/${conversationId}`, { cache: "no-store" });
    if (!res.ok) return "failed";
    const d = (await res.json()) as { messages?: unknown };
    if (!Array.isArray(d?.messages)) return "failed";
    return (d.messages as Array<Record<string, unknown>>).some(
      (m) =>
        (m.authorType ?? m.author_type) === "agent" &&
        !(m.isInternalNote ?? m.is_internal_note) &&
        String(m.body ?? "").trim() === words &&
        madeSincePress((m.createdAt ?? m.created_at) as string | undefined, pressedAt) === true,
    )
      ? "sent"
      : "absent";
  } catch {
    return "failed";
  }
}

export function CareRadialHome() {
  const [convos, setConvos] = useState<Conv[]>([]);
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [rcdOpen, setRcdOpen] = useState(false); // Raw Conversation Data sheet

  const [sheet, setSheet] = useState<{
    tool: ToolKey;
    label: string;
    loading: boolean;
    result: string | null;
    error: string | null;
    // Summarize and Dissect: the run's hold key, as on the desktop (`${tool}:${conversation}`).
    key?: string;
    // The route's control-window guidance line, and the stand-in line when the answer had no text to show: neither is a
    // paid answer, so neither holds the update (cross-exam round 60; the desktop panel excludes suppressed too).
    suppressed?: boolean;
    fallback?: boolean;
  } | null>(null);
  // Summarize and Dissect save nothing, and their routes take a run claim (sweep 2026-12-26, A21): a lost answer was
  // freed at once with "Couldn't reach the server.", which may be false (the run may be going, and paid for). It is now
  // held as the desktop holds it, by the same hook and window, until that run has had time to finish.
  const toolHold = usePaidRunHold(CARE_TOOL_MAX_S, "care-mobile-tool");

  const [reply, setReply] = useState<{
    text: string;
    sending: boolean;
    error: string | null;
    sent: boolean;
    // The words may already have reached the customer and the agent was asked; the next tap sends them anyway.
    confirmResend?: boolean;
    // Ask Coach grades the DRAFT on this same surface (A16 compose) — Coach needs
    // a non-empty draft (the route requires min length 1), so it lives here.
    coach?: { loading: boolean; suggestion: string | null; error: string | null };
    // What the agent had typed when a Co-Pilot draft replaced it, to put back (supervisor round 30), as on the desktop.
    replaced?: string;
    // Said in place of "Sent." when the send got no answer and the conversation read afterwards showed it.
    sentNote?: string;
    // A send with no answer whose read-back failed: these words wait behind a Try again that only reads, and where and
    // when they were sent (sweep 2026-12-26).
    held?: { words: string; to: string; at: number };
  } | null>(null);

  const [moreOpen, setMoreOpen] = useState(false);
  const [reading, setReading] = useState<{
    loading: boolean;
    messages: { authorType: string; body: string }[];
    error: string | null;
  } | null>(null);

  const touchStartY = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/care/agent/inbox?enriched=1");
      if (!res.ok) {
        setError("Couldn't load.");
        return;
      }
      const d = await res.json();
      // Field names verified against EnrichedConversation (src/lib/data/care.ts):
      // the customer name is customer.name; there is NO message-preview field in
      // the enriched inbox payload, so the card falls back to subject (honest —
      // a true last-message snippet isn't in this response).
      const list: Conv[] = (d.conversations ?? []).map(
        (c: Record<string, unknown>) => ({
          id: c.id as string,
          subject: (c.subject as string | null) ?? null,
          customerName:
            (c.customer as { name?: string | null } | null)?.name ?? null,
          lastMessagePreview: null,
          status: (c.status as string | null) ?? null,
          priority: (c.priority as string | null) ?? null,
        })
      );
      setConvos(list);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = convos[idx] ?? null;
  const openCount = convos.filter(
    (c) => c.status !== "closed" && c.status !== "resolved"
  ).length;
  const criticalCount = convos.filter(
    (c) =>
      c.priority === "urgent" ||
      c.status === "needs_guidance" ||
      c.status === "blocked"
  ).length;

  // Swipe up/down on the center cycles the conversation LIST (founder ③).
  function cycle(dir: 1 | -1) {
    if (convos.length === 0) return;
    setIdx((i) => (i + dir + convos.length) % convos.length);
  }
  function onTouchStart(e: React.TouchEvent) {
    touchStartY.current = e.touches[0]?.clientY ?? null;
  }
  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStartY.current;
    touchStartY.current = null;
    if (start == null) return;
    const end = e.changedTouches[0]?.clientY ?? start;
    const dy = end - start;
    if (Math.abs(dy) < 30) {
      // A tap (not a swipe) on the center: first tap unlocks the ring.
      if (!unlocked) setUnlocked(true);
      return;
    }
    cycle(dy < 0 ? 1 : -1); // swipe up → next, swipe down → previous
  }

  async function sendReply() {
    if (!current || !reply || !reply.text.trim() || reply.sending) return;
    const sentTo = current.id;
    const words = reply.text.trim();
    // These words got no answer and the conversation could not be read: they wait for Try again (sweep 2026-12-26).
    if (reply.held && reply.held.words === words && reply.held.to === sentTo) return;
    // The same words got no answer before (here or on the desktop inbox in this tab): the customer may already have
    // them, so the first tap asks and the next one sends (cross-exam round 19, parity with the desktop confirm).
    const maybeSent = readUnconfirmedReply(sentTo, words);
    if (maybeSent && !reply.confirmResend) {
      setReply({
        ...reply,
        confirmResend: true,
        error: maybeSent.checked
          ? "These words were not confirmed as sent the last time, and the conversation did not show them afterwards. The customer may still have them. Tap Send again anyway to send them."
          : "These words were not confirmed as sent the last time, so the customer may already have them. Open the conversation to check, or tap Send again anyway to send them.",
      });
      return;
    }
    // Not cleared until a send lands: a refused re-send puts the words back, and the next tap must still ask (cross-exam
    // round 21).
    setReply({ ...reply, sending: true, error: null, confirmResend: false });
    // The kept copy is forgotten as the send starts, so a reply that went out can never come back to be sent twice; a
    // clear refusal keeps it again below, and an answer that never came does not (the customer may have it).
    keepPhoneReply(sentTo, "");
    // The answer acts on the sheet as it is then (the Coach may have answered meanwhile), never on the copy taken here.
    const unsent = (error: string) => setReply((r) => (r ? { ...r, sending: false, error } : r));
    const pressedAt = Date.now();
    // No answer, or one that could not confirm the save: read the conversation before Send is offered again.
    const lost = async () => {
      markUnconfirmedReply(sentTo, words, false);
      settleLostSend(sentTo, words, pressedAt, await readSent(sentTo, words, pressedAt));
    };
    try {
      // SAME agent-reply route as desktop — the AI honesty/handoff logic applies
      // server-side (A21/A31: one engine). Plain reply = { body }.
      const res = await fetch(
        `/api/care/agent/conversations/${sentTo}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: words }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // A failure with no sentence is a gateway timeout or a crash, which can come after the reply was posted: the same
        // line as no answer (cross-exam round 16). Signed out: the one sentence every screen uses (supervisor round 13).
        const said = data?.detail ?? data?.error;
        const signedOut = isSignedOut(res.status, data);
        // The route's mayHaveLanded (it could not confirm the save) is the same as no answer: asked before a re-send.
        if (!signedOut && (data?.mayHaveLanded === true || typeof said !== "string")) return await lost();
        keepPhoneReply(sentTo, words); // refused or signed out: nothing was posted, so it is kept for a sign-in
        unsent(signedOut ? SIGNED_OUT : said);
        return;
      }
      clearUnconfirmedReply(sentTo, words);
      setReply({ text: "", sending: false, error: null, sent: true });
      window.setTimeout(() => setReply(null), 1500);
    } catch {
      // No answer: the server may have taken the reply, so the conversation is read before it can go again (round 14).
      await lost();
    }
  }

  // What the read after a lost send showed (sweep 2026-12-26). The words are compared with the sheet as it is now: Send
  // again anyway and the hold apply only while the sheet still holds the words that were sent.
  function settleLostSend(sentTo: string, words: string, pressedAt: number, seen: "sent" | "absent" | "failed") {
    if (seen === "sent") {
      clearUnconfirmedReply(sentTo, words);
      setReply((r) => (r ? { text: "", sending: false, error: null, sent: true, sentNote: SEND_LANDED } : r));
      return;
    }
    if (seen === "absent") {
      // Read and not there: said so if the same words are asked about again.
      markUnconfirmedReply(sentTo, words, true);
      setReply((r) => (r ? { ...r, sending: false, error: SEND_ABSENT, confirmResend: r.text.trim() === words, held: undefined } : r));
      return;
    }
    setReply((r) => (r ? { ...r, sending: false, error: null, confirmResend: false, held: { words, to: sentTo, at: pressedAt } } : r));
  }
  // Try again on a held send: it only reads the conversation.
  async function recheckHeld() {
    const h = reply?.held;
    if (!h) return;
    settleLostSend(h.to, h.words, h.at, await readSent(h.to, h.words, h.at));
  }

  // Open a conversation to READ its messages (founder: the "Open to read" affordance
  // was inert). Loads the thread via the same messages route and shows it in a sheet.
  async function openRead(convId: string) {
    setReading({ loading: true, messages: [], error: null });
    try {
      // GET the conversation detail — /messages is POST-only (send a reply), so a GET
      // there 405'd (founder 2026-07-25). The [id] route returns { conversation, messages }.
      const res = await fetch(`/api/care/agent/conversations/${convId}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setReading({
          loading: false,
          messages: [],
          error: data?.detail ?? data?.error ?? "Couldn't load.",
        });
        return;
      }
      const msgs = (data?.messages ?? []).map(
        (m: Record<string, unknown>) => ({
          authorType:
            (m.authorType as string) ?? (m.author_type as string) ?? "customer",
          body: (m.body as string) ?? "",
        })
      );
      setReading({ loading: false, messages: msgs, error: null });
    } catch {
      setReading({
        loading: false,
        messages: [],
        error: "Couldn't reach the server.",
      });
    }
  }

  // Co-Pilot drafts a reply from the thread (route returns {draft}) → prefill the
  // reply sheet so the agent edits + sends. This is the desktop behavior (A21).
  async function runCoPilot() {
    if (!current) return;
    setSheet({ tool: "copilot", label: "Co-Pilot", loading: true, result: null, error: null });
    try {
      const res = await fetch(
        `/api/care/agent/conversations/${current.id}/co-pilot`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || typeof data?.draft !== "string") {
        setSheet({
          tool: "copilot",
          label: "Co-Pilot",
          loading: false,
          result: null,
          // §3.4 control window: say so, as the desktop does, rather than "unavailable".
          error: data?.suppressed ? (data.message ?? "Co-Pilot is in control window — draft solo for now.") : data?.detail ?? data?.error ?? "Co-Pilot unavailable.",
        });
        return;
      }
      setSheet(null);
      // The agent's words (open in the sheet, or kept from before it closed) are kept to put back: the draft replaced
      // them with no way back (supervisor round 30). The kept store holds the draft, as the composer does on the desktop.
      const mine = reply && !reply.sent ? reply.text : keptPhoneReply(current.id);
      setReply({
        text: data.draft,
        sending: false,
        error: null,
        sent: false,
        ...(mine.trim() && mine !== data.draft ? { replaced: mine } : {}),
      });
      keepPhoneReply(current.id, data.draft);
    } catch {
      setSheet({
        tool: "copilot",
        label: "Co-Pilot",
        loading: false,
        result: null,
        error: AI_NO_ANSWER,
      });
    }
  }

  // Ask Coach grades the CURRENT reply draft (route requires a non-empty draft).
  async function gradeCoach() {
    if (!current || !reply || !reply.text.trim()) return;
    const draft = reply.text;
    setReply({ ...reply, coach: { loading: true, suggestion: null, error: null } });
    try {
      const res = await fetch(
        `/api/care/agent/conversations/${current.id}/ask-coach`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draft, mode: "ask" }),
        }
      );
      const data = await res.json().catch(() => null);
      const suggestion =
        typeof data?.response?.suggestedRevision === "string"
          ? data.response.suggestedRevision
          : typeof data?.response?.classification === "string"
            ? data.response.classification
            : null;
      setReply((r) =>
        r
          ? {
              ...r,
              coach: {
                loading: false,
                suggestion: res.ok ? suggestion : null,
                error: res.ok
                  ? suggestion
                    ? null
                    : data?.suppressed
                      ? "Coach is in control window — no guidance on this account yet."
                      : "Coach had nothing to add."
                  : data?.detail ?? data?.error ?? "Coach unavailable.",
              },
            }
          : r
      );
    } catch {
      setReply((r) =>
        r ? { ...r, coach: { loading: false, suggestion: null, error: AI_NO_ANSWER } } : r
      );
    }
  }

  async function runTool(tool: ToolKey, label: string) {
    if (!unlocked) {
      setUnlocked(true);
      return;
    }
    if (!current) return;
    // Co-Pilot drafts INTO the reply; Ask Coach grades the reply draft — both route
    // through the reply sheet, not the read-only result sheet (A16 compose, A21).
    if (tool === "copilot") {
      void runCoPilot();
      return;
    }
    if (tool === "coach") {
      setReply(
        (r) => r ?? { text: keptPhoneReply(current.id), sending: false, error: null, sent: false }
      );
      return;
    }
    if (tool === "task") {
      // Spawn Task needs the full conversation context (SpawnSchema) — a one-shot
      // POST here would 400. Open the conversation, where that flow already lives,
      // instead of shipping a broken button (§3.4 honesty / A31). Mobile-native task
      // spawn is a follow-up.
      window.location.href = `/dashboard/care/conversations/${current.id}`;
      return;
    }
    // Held per tool and conversation (review round 49). The routes' claim is the conversation and its newest visible
    // message (careToolRunKey), which the phone's inbox does not carry, so this key is that claim or broader, never
    // narrower: a message that arrives during a hold keeps that one conversation's tool held until the hold ends.
    const key = `${tool}:${current.id}`;
    setSheet({ tool, label, loading: true, result: null, error: null, key });
    const { url, body } = toolRequest(tool, current.id);
    const out = await toolHold.send<Record<string, unknown>>(key, () =>
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      }),
    );
    // The answer lands only on the sheet still open for this run.
    const put = (next: { result: string | null; error: string | null; suppressed?: boolean; fallback?: boolean }) =>
      setSheet((s) => (s && s.key === key ? { ...s, loading: false, ...next } : s));
    // Lost, already being written, or held from an earlier press: the sheet's held line says so.
    if (out.kind === "skipped" || out.kind === "held") return put({ result: null, error: null });
    if (out.kind === "refused") {
      const data = out.body as { detail?: string; error?: string } | null;
      return put({
        result: null,
        error: isSignedOut(out.status, data) ? SIGNED_OUT : data?.detail ?? data?.error ?? `${label} unavailable.`,
      });
    }
    const result = pickResultText(out.body);
    put({
      result,
      error: null,
      suppressed: (out.body as { suppressed?: unknown } | null)?.suppressed === true,
      fallback: result === RESULT_FALLBACK,
    });
  }

  const sheetHold = sheet?.key ? toolHold.holds[sheet.key] : undefined;

  return (
    <div className="fixed inset-0 z-[60] top-[var(--top-notices-h,0px)] bottom-[var(--update-banner-h,0px)] flex flex-col bg-[#0a0a0f] text-white overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-amber-400" aria-hidden />
          <div className="leading-tight">
            <p className="text-sm font-bold tracking-wide">ELOSTATE</p>
            <p className="text-[10px] text-amber-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" />
              LIVE
            </p>
          </div>
          {/* More tools (founder 2026-07-25): Dissect + Spawn Task live here, top-left,
              behind a wrench — off the ring to declutter it. */}
          <div className="relative ml-1">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-label="More tools"
              className="p-2 rounded-full border border-white/10 text-amber-400 active:bg-white/5"
            >
              <Wrench className="w-4 h-4" aria-hidden />
            </button>
            {moreOpen && (
              <>
                <div
                  className="fixed inset-0 z-[64]"
                  onClick={() => setMoreOpen(false)}
                  aria-hidden
                />
                <div className="absolute left-0 top-11 z-[65] w-44 rounded-xl border border-white/10 bg-[#111119] py-1 shadow-lg">
                  {MORE_TOOLS.map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      void runTool(key, label);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-sm text-white/85 hover:bg-white/5"
                  >
                    <Icon className="w-4 h-4 text-amber-400" aria-hidden />
                    {label}
                  </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        {/* Escape hatch — keeps a phone user on desktop for the session if they prefer. */}
        <button
          type="button"
          onClick={() => {
            try {
              sessionStorage.setItem(CARE_PREFER_DESKTOP_KEY, "1");
            } catch {
              /* ignore */
            }
            window.location.href = "/dashboard/care";
          }}
          className="text-[11px] text-white/40 border border-white/10 rounded-full px-2.5 py-1"
        >
          Desktop
        </button>
      </header>

      {/* Welcome / status card */}
      <div className="mx-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <p className="text-base font-semibold">Your streamlined C.A.R.E.</p>
        <p className="mt-1 text-xs text-white/50">
          {loading
            ? "Loading your conversations…"
            : convos.length === 0
              ? "No conversations yet."
              : `${openCount} open · tap the center, then use the ring.`}
        </p>
      </div>

      {/* Radial */}
      <div className="flex-1 flex items-center justify-center px-4">
        <div className="relative w-[320px] h-[320px] max-w-[86vw] max-h-[86vw]">
          {/* Ring tools */}
          {TOOLS.map(({ key, label, Icon, pos }) => (
            <button
              key={key}
              type="button"
              onClick={() => runTool(key, label)}
              aria-label={label}
              className={`absolute ${pos} w-[86px] h-[86px] rounded-full flex flex-col items-center justify-center gap-1 border transition-all ${
                unlocked
                  ? "border-amber-400/70 bg-black/60 shadow-[0_0_20px_-2px_rgba(245,200,66,0.5)]"
                  : "border-white/10 bg-black/40 opacity-40"
              }`}
            >
              <Icon className="w-5 h-5 text-amber-400" aria-hidden />
              <span className="text-[10px] font-medium text-amber-300/90">{label}</span>
            </button>
          ))}

          {/* Center — Conversations. Tap first to unlock; swipe to cycle. */}
          <button
            type="button"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            onClick={() => {
              if (!unlocked) setUnlocked(true);
            }}
            aria-label="Conversations — tap to activate, swipe up or down to browse"
            className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[130px] h-[130px] rounded-full flex flex-col items-center justify-center gap-1 border-2 ${
              unlocked
                ? "border-amber-400 bg-black shadow-[0_0_40px_-4px_rgba(245,200,66,0.6)]"
                : "border-amber-400/60 bg-black/80 animate-pulse"
            }`}
          >
            <MessageSquare className="w-7 h-7 text-amber-400" aria-hidden />
            <span className="text-xs font-semibold text-amber-300">Conversations</span>
            {unlocked && (
              <span className="text-[9px] text-white/40 flex items-center gap-0.5">
                <ChevronUp className="w-2.5 h-2.5" /> swipe <ChevronDown className="w-2.5 h-2.5" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Current conversation (below the radial) */}
      <div className="mx-5 mb-2 min-h-[64px]">
        {error ? (
          <p className="text-xs text-red-300" role="alert">
            {error}
          </p>
        ) : loading ? (
          <p className="text-xs text-white/40 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
          </p>
        ) : !unlocked ? (
          <p className="text-xs text-white/40 text-center">
            Tap the glowing center to begin.
          </p>
        ) : current ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">
                {current.customerName ?? "Anonymous"}
              </p>
              <p className="text-[10px] text-white/40 font-mono">
                {idx + 1}/{convos.length}
              </p>
            </div>
            <p className="mt-0.5 text-xs text-white/50 line-clamp-1">
              {current.subject ?? "No subject yet"}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openRead(current.id)}
                className="rounded-lg border border-white/15 text-white/80 text-sm font-medium py-2"
              >
                Open to read
              </button>
              <button
                type="button"
                onClick={() =>
                  setReply({ text: keptPhoneReply(current.id), sending: false, error: null, sent: false })
                }
                className="rounded-lg bg-amber-400 text-[#09090B] text-sm font-semibold py-2"
              >
                Reply
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-white/40">No conversations.</p>
        )}
      </div>

      {/* Info cards */}
      <div className="mx-5 mb-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[11px] font-semibold text-amber-300">Guide, don&apos;t overtake</p>
          <p className="mt-1 text-[10px] text-white/45 leading-snug">
            The tools surface options — you make the final call.
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <p className="text-[11px] font-semibold">Critical &amp; Blocked</p>
          <p className="mt-1 text-[10px] text-white/45 leading-snug">
            {criticalCount === 0
              ? `None critical. ${openCount} open, all tracking.`
              : `${criticalCount} need attention.`}
          </p>
        </div>
      </div>

      {/* Bottom nav */}
      {/* Bottom nav — FUNCTIONAL destinations only (founder: no decorative buttons).
          Tasks + Search dropped (no route exists — shipping them would repeat the
          "looks actionable but isn't" problem). */}
      <nav className="flex items-center justify-around border-t border-white/10 px-8 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <button
          type="button"
          onClick={() => {
            setUnlocked(true);
            void load();
          }}
          className="p-2 text-amber-400"
          aria-label="Home / refresh"
        >
          <Home className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => (current ? openRead(current.id) : setUnlocked(true))}
          className="p-2 text-white/50 hover:text-amber-400"
          aria-label="Read current conversation"
        >
          <MessageSquare className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => setRcdOpen(true)}
          className="p-2 text-white/50 hover:text-amber-400"
          aria-label="Raw Conversation Data"
        >
          <Layers className="w-5 h-5" />
        </button>
        <a
          href="/dashboard/care/settings"
          className="p-2 text-white/50 hover:text-amber-400"
          aria-label="Settings"
        >
          <Settings className="w-5 h-5" />
        </a>
      </nav>

      {rcdOpen && <RcdMobileSheet onClose={() => setRcdOpen(false)} />}

      {/* Cross-exam round 59: a Summarize or Dissect answer on the sheet is saved nowhere, so a reload loses it. Cross-exam
          round 60: the control-window line and the stand-in line are not paid answers, so they are not marked. */}
      <UnsavedResult shown={!!sheet && !sheet.loading && !sheet.error && !sheetHold && !sheet.suppressed && !sheet.fallback && !!sheet.result?.trim()} />
      {/* Tool result sheet */}
      {sheet && (
        <div
          className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[70] bg-black/60 flex items-end"
          onClick={() => setSheet(null)}
        >
          <div
            className="w-full max-h-[70vh] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-[#111119] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-amber-300">{sheet.label}</p>
              <button
                type="button"
                onClick={() => setSheet(null)}
                aria-label="Close"
                className="p-1 text-white/50 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {sheet.loading ? (
              <p className="text-xs text-white/50 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking…
              </p>
            ) : sheet.error ? (
              <p className="text-xs text-red-300" role="alert">
                {sheet.error}
              </p>
            ) : sheetHold ? (
              <p className="text-xs text-amber-300" role="status">
                {heldRunLine(sheetHold, TOOL_NOUN[sheet.tool] ?? sheet.label, "it is not asked for again")}
              </p>
            ) : sheet.key && toolHold.freed === sheet.key && sheet.result === null ? (
              <p className="text-xs text-amber-300" role="alert">
                {freedRunLine(TOOL_NOUN[sheet.tool] ?? sheet.label)}{" "}
                <button type="button" onClick={() => void runTool(sheet.tool, sheet.label)} className="font-semibold underline">
                  Ask again
                </button>
              </p>
            ) : (
              <p className="text-sm text-white/85 whitespace-pre-wrap leading-relaxed">
                {sheet.result}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Reply compose sheet — SAME agent-reply route as desktop (A21/A31). */}
      {reply && (
        <div
          className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[70] bg-black/60 flex items-end"
          onClick={() => !reply.sending && setReply(null)}
        >
          {/* max-h-full + scroll (cross-exam round 62): the overlay ends above the update notice, so on a short screen a
              tall reply sheet scrolls instead of pushing its header and Close past the top. */}
          <div
            className="w-full max-h-full overflow-y-auto rounded-t-2xl border-t border-white/10 bg-[#111119] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-amber-300">
                Reply to {current?.customerName ?? "customer"}
              </p>
              <button
                type="button"
                onClick={() => !reply.sending && setReply(null)}
                aria-label="Close"
                className="p-1 text-white/50 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {reply.sent ? (
              <p role="status" className="text-sm text-emerald-300">{reply.sentNote ?? "Sent."}</p>
            ) : (
              <>
                <textarea aria-label="Type your reply"
                  value={reply.text}
                  onChange={(e) => {
                    setReply({ ...reply, text: e.target.value, confirmResend: false });
                    if (current) keepPhoneReply(current.id, e.target.value);
                  }}
                  // Read-only while the reply sends: the answer restores the sheet as it was sent, so text typed meanwhile
                  // was lost (cross-exam round 16).
                  readOnly={reply.sending}
                  placeholder="Type your reply…"
                  rows={4}
                  autoFocus
                  className="w-full rounded-lg bg-black/50 border border-white/10 p-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-amber-400/50 resize-none"
                />
                {reply.replaced && (
                  <p role="status" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/60">
                    The Co-Pilot draft replaced what you typed.
                    <button
                      type="button"
                      onClick={() => {
                        const back = reply.replaced ?? "";
                        setReply({ ...reply, text: back, replaced: undefined, confirmResend: false });
                        if (current) keepPhoneReply(current.id, back);
                      }}
                      className="font-semibold text-amber-300 underline"
                    >
                      Put back what you typed
                    </button>
                  </p>
                )}
                {reply.error && (
                  <p className="mt-2 text-xs text-red-300" role="alert">
                    {reply.error}
                  </p>
                )}
                {reply.held && reply.held.words === reply.text.trim() && !reply.sending && (
                  <LoadFailedLine onRetry={recheckHeld} className="mt-2 text-xs text-red-300">{SEND_UNREAD}</LoadFailedLine>
                )}
                {/* Ask Coach — grades the draft on this surface (A16). */}
                <button
                  type="button"
                  onClick={gradeCoach}
                  disabled={!reply.text.trim() || reply.coach?.loading || reply.sending}
                  className="mt-3 w-full rounded-lg border border-amber-400/50 text-amber-300 text-xs font-medium py-2 disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  {reply.coach?.loading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                  )}
                  <GraduationCap className="w-3.5 h-3.5" aria-hidden /> Ask Coach to check this
                </button>
                {reply.coach && !reply.coach.loading && (
                  <div className="mt-2 rounded-lg border border-white/10 bg-black/40 p-3">
                    {reply.coach.error ? (
                      <p role="alert" className="text-xs text-red-300">{reply.coach.error}</p>
                    ) : reply.coach.suggestion ? (
                      <>
                        <p className="text-[10px] uppercase tracking-widest text-amber-300/70 font-bold mb-1">
                          Coach suggests
                        </p>
                        <p className="text-xs text-white/85 whitespace-pre-wrap leading-relaxed">
                          {reply.coach.suggestion}
                        </p>
                        {/* Not while the reply sends (cross-exam round 17): the box is read-only then, and this rewrote it, so
                            the sheet said "Sent." over a revision that was never sent. */}
                        <button
                          type="button"
                          disabled={reply.sending}
                          onClick={() =>
                            setReply((r) =>
                              r && !r.sending ? { ...r, text: r.coach?.suggestion ?? r.text } : r
                            )
                          }
                          className="mt-2 text-[11px] text-amber-300 underline disabled:opacity-40"
                        >
                          Use this
                        </button>
                      </>
                    ) : null}
                  </div>
                )}
                <button
                  type="button"
                  onClick={sendReply}
                  disabled={reply.sending || !reply.text.trim() || (!!reply.held && reply.held.words === reply.text.trim())}
                  className="mt-3 w-full rounded-lg bg-amber-400 text-[#09090B] text-sm font-semibold py-2.5 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {reply.sending && (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                  )}
                  {reply.confirmResend ? "Send again anyway" : "Send reply"}
                </button>
                <p className="mt-2 text-[10px] text-white/40 text-center">
                  The customer sees this. Your AI&apos;s honesty &amp; handoff rules
                  still apply.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Read-messages sheet — makes "Open to read" functional (founder 2026-07-25). */}
      {reading && (
        <div
          className="fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)] z-[70] bg-black/60 flex items-end"
          onClick={() => setReading(null)}
        >
          <div
            className="w-full max-h-[75vh] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-[#111119] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold text-amber-300">
                {current?.customerName ?? "Conversation"}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReading(null);
                    // The reply kept for this conversation comes back, as from the main Reply (supervisor round 30).
                    setReply({ text: current ? keptPhoneReply(current.id) : "", sending: false, error: null, sent: false });
                  }}
                  className="text-xs font-semibold text-[#09090B] bg-amber-400 rounded-full px-3 py-1"
                >
                  Reply
                </button>
                <button
                  type="button"
                  onClick={() => setReading(null)}
                  aria-label="Close"
                  className="p-1 text-white/50 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {reading.loading ? (
              <p className="text-xs text-white/50 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
              </p>
            ) : reading.error ? (
              <p className="text-xs text-red-300" role="alert">
                {reading.error}
              </p>
            ) : reading.messages.length === 0 ? (
              <p className="text-xs text-white/50">No messages yet.</p>
            ) : (
              <div className="space-y-3">
                {reading.messages.map((m, i) => (
                  <div
                    key={i}
                    className={m.authorType === "customer" ? "" : "text-right"}
                  >
                    <p className="text-[10px] uppercase tracking-widest text-white/40 mb-0.5">
                      {m.authorType === "customer"
                        ? "Customer"
                        : m.authorType === "ai"
                          ? "AI"
                          : "Agent"}
                    </p>
                    <p
                      className={`inline-block rounded-xl px-3 py-2 text-sm whitespace-pre-wrap text-left ${
                        m.authorType === "customer"
                          ? "bg-white/[0.06] text-white/85"
                          : "bg-amber-400/15 text-white/90"
                      }`}
                    >
                      {m.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
