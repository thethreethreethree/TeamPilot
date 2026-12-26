"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { usePathname } from "next/navigation";
import {
  Loader2,
  MessageCircle,
  Phone,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { VoiceSurface } from "./voice/VoiceSurface";
import { useVoiceMode } from "./voice/useVoiceMode";
import { LearningHint } from "@/components/learning/LearningHint";
import { HandoffCard, type HandoffCardPayload } from "./HandoffCard";
import { DEFAULT_BUSINESS_TYPE, type BusinessType } from "@/lib/care/handoverTopics";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { copiesOf, readBackSent, unsentLine, switchedUnsentLine, restoreUnsent, KEPT_NO_REPLY, saidSaved, heldIn, heldNote, dropHeld, notSentLine } from "@/lib/care/sendReadBack";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { startIdFor, type KeptStartId } from "@/lib/care/startRequestId";

/**
 * Route prefixes where the customer-facing Care widget MUST NOT
 * render. These are agent-side workspaces (C.A.R.E inbox, topic
 * chats) where the Jeff FAB visually collides with the agent's
 * own send/compose surface and signals nothing useful to the
 * agent who is already inside the agent product. The widget
 * remains everywhere else (public marketing pages + the rest of
 * the dashboard) because that's where it serves a real visitor.
 */
const WIDGET_HIDDEN_PREFIXES = [
  "/dashboard/care",
  "/dashboard/chats",
  // /widget/* is the customer-facing embedded Care widget itself. The global Jeff FAB must NOT
  // render there — it can't escape the root layout, so without this it appears as a DUPLICATE chat
  // bubble on top of the embedded widget on a customer's own site (audit V5 2026-07-22).
  "/widget",
  // A call shared with a customer shows only the call (RSS Phase 10; review 2026-11-29).
  "/share",
  // An embedded call is framed in someone else's page (RSS Phase 10b).
  "/embed",
];

/**
 * Customer-facing Care chat widget. Floats bottom-right; expands to
 * a chat panel on tap. Customer talks to AI first; if the AI hands
 * off, a teammate picks up from the inbox.
 *
 * State persistence: conversation id + session token are stored in
 * localStorage so a visitor can navigate around the site without
 * losing their conversation. Per §A10 we don't load any data the
 * customer didn't author themselves — no fingerprinting, no
 * profile pre-fill.
 *
 * Visual posture: looks like a real support chat (Intercom-shaped)
 * but warmer in voice and lower-friction. No "please describe your
 * issue in 200 characters" forms. Just open it and type.
 */

const STORAGE_KEY = "elostate-care-session";
// Read-receipt: ms timestamp of when the customer last VIEWED the conversation (widget open).
// Persisted so a returning visitor who already read a reply doesn't see a false unread dot.
const LASTVIEW_KEY = "elostate-care-lastview";

type StoredSession = {
  conversationId: string;
  sessionToken: string;
};

type Message = {
  id: string;
  authorType: "customer" | "ai" | "agent" | "system";
  body: string;
  createdAt: string;
  kind?: "message" | "attachment" | "system";
  mediaUrl?: string | null;
  mediaType?: string | null;
};

function loadSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (parsed.conversationId && parsed.sessionToken) return parsed;
  } catch {
    /* malformed → ignore */
  }
  return null;
}

function saveSession(session: StoredSession) {
  if (typeof window === "undefined") return;
  // localStorage.setItem THROWS in Safari private mode / disabled storage / quota-exceeded.
  // loadSession already guards the read; guard the write too (was an asymmetric oversight) so a
  // private-browsing customer never crashes the widget — the session just won't persist across reloads.
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* storage unavailable — degrade to in-memory session for this page load */
  }
}

function clearSession() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

export function CareChatWidget() {
  const [confirm, confirmDialog] = useConfirmDialog();
  const pathname = usePathname();
  const hiddenHere =
    pathname !== null &&
    WIDGET_HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  // Read-receipt: when the customer last viewed the conversation (ms). Restored from
  // localStorage so a prior read isn't forgotten; drives the unread dot on the bubble.
  const [lastViewedAt, setLastViewedAt] = useState<number>(0);
  const [draft, setDraft] = useState("");
  // Words put back when the thread could not be read to see whether they were kept: Send waits, so one press never sends
  // the team the same message twice (supervisor round 32, as the team chat does), until Try again reads the thread
  // (sweep 2026-12-25: the only way out was to change the words). unsureCtx is the send it reads for.
  const [unsureBody, setUnsureBody] = useState<string | null>(null);
  const held = heldIn(draft, unsureBody) !== null;
  const unsureCtx = useRef<{ conversationId: string; sessionToken: string; before: number | null; pressedAt: number; gen: number } | null>(null);
  // Words that may already be in the conversation before Start new: while they are still in the box Send reads
  // "Send anyway", a deliberate press, never a plain Send (cross-exam round 35).
  const [switchedBody, setSwitchedBody] = useState<string | null>(null);
  const sendAnyway = !held && heldIn(draft, switchedBody) !== null;
  const [sending, setSending] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [conversationClosed, setConversationClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The line naming Send anyway goes once the words are changed and the button is the plain Send again (supervisor round 37).
  const shownError = error === switchedUnsentLine(null) && !sendAnyway ? null : error;
  // A send whose words were kept but whose reply never came: said, not an error (KEPT_NO_REPLY).
  const [notice, setNotice] = useState<string | null>(null);
  // Handover capture (0188): the card that appears when Jeff hands off to a human.
  const [handoffNeeded, setHandoffNeeded] = useState(false);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [businessType, setBusinessType] = useState<BusinessType>(DEFAULT_BUSINESS_TYPE);
  const [handoffSubmitting, setHandoffSubmitting] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  // F1 (A34/§3.4): true when the server couldn't persist the concern (pre-0188 window) —
  // we tell the customer honestly rather than implying it was captured.
  const [concernDeferredNote, setConcernDeferredNote] = useState(false);
  // Proactive (§1.5.2, founder's "smooth customer interaction"): the conversation is with a
  // human now (ai_responding=false). Drives a standing "an agent will reply" indicator so the
  // customer isn't left in apparent silence after the one-time handoff notice scrolls away.
  const [handedOff, setHandedOff] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Restore session on mount.
  useEffect(() => {
    const existing = loadSession();
    if (existing) setSession(existing);
  }, []);

  // Read-receipt: restore the last-viewed timestamp on mount so a returning visitor who
  // already read a reply doesn't get a false unread dot.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(LASTVIEW_KEY);
      if (raw) setLastViewedAt(Number(raw) || 0);
    } catch {
      /* storage unavailable (private browsing) — no restored read-receipt, harmless */
    }
  }, []);

  // Read-receipt: while the widget is open the customer is looking, so everything up to now
  // counts as seen — mark viewed on open and as new messages arrive during an open session.
  // When closed, lastViewedAt is frozen, so a later agent/AI reply lights the unread dot.
  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setLastViewedAt(now);
    try {
      if (typeof window !== "undefined")
        window.localStorage.setItem(LASTVIEW_KEY, String(now));
    } catch {
      /* storage unavailable (private browsing) — read-receipt just won't persist, harmless */
    }
  }, [open, messages.length]);

  // Auto-focus the composer when the panel opens.
  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Auto-scroll to the bottom whenever new messages land.
  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, aiThinking]);

  // Load message history when a session exists and the panel opens.
  // The conversation whose thread this widget has read at least once. Until then the on-screen list is not the thread,
  // so a send's read-back cannot tell an earlier copy of the same words from this one (sendReadBack.ts).
  const threadReadFor = useRef<string | null>(null);
  // Bumped when the visitor starts a new conversation: a send that settles after that belongs to the old thread and
  // must not put it back on screen (cross-exam round 29).
  const sessionGen = useRef(0);
  // The thread as last rendered, for the voice turn's count (useVoiceMode copiesBefore).
  const messagesRef = useRef<Message[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const loadMessages = useCallback(async () => {
    if (!session) return;
    try {
      const res = await fetch(
        `/api/care/conversations/${session.conversationId}/messages`,
        {
          headers: { "x-care-session": session.sessionToken },
        }
      );
      if (!res.ok) {
        if (res.status === 404 || res.status === 410) {
          // Conversation gone or closed — wipe local and start fresh.
          clearSession();
          setSession(null);
          setMessages([]);
        }
        return;
      }
      const data = await res.json();
      setMessages(data.messages ?? []);
      if (Array.isArray(data.messages)) threadReadFor.current = session.conversationId;
      if (data.conversation?.status === "closed") {
        setConversationClosed(true);
      }
      if (data.businessType) setBusinessType(data.businessType as BusinessType);
      // Show the capture card if the server says this conversation was handed to a human
      // and the customer hasn't been captured yet (persists across reloads).
      if (data.handoffCaptureNeeded) setHandoffNeeded(true);
      if (typeof data.conversation?.aiResponding === "boolean") {
        setHandedOff(data.conversation.aiResponding === false);
      }
    } catch (e) {
      console.warn("[care widget] couldn't load messages", e);
    }
  }, [session]);

  useEffect(() => {
    if (open && session) {
      void loadMessages();
    }
  }, [open, session, loadMessages]);

  // Poll for new messages while the panel is open — this is what lets an AGENT's reply
  // (after a handoff) land in the customer's open widget without a refresh. Without it the
  // direct widget went silent post-handoff: the customer sent messages but never saw the
  // human's response until they reopened the chat — the "no smooth customer interaction"
  // gap. Mirrors the embedded widget: 4s, paused when the tab is hidden or a send is in
  // flight (so we never clobber optimistic state), only while open + session. loadMessages
  // already handles 404/410 by clearing local state.
  const sendingRef = useRef(false);
  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);
  useEffect(() => {
    if (!open || !session) return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (sendingRef.current) return;
      void loadMessages();
    }, 4000);
    return () => window.clearInterval(id);
  }, [open, session, loadMessages]);

  // Read-receipt (2026-07-24): a GENTLE poll while COLLAPSED with an active session, so a reply
  // that lands while the widget is closed is fetched and lights the unread dot. Without this the
  // dot could never light (the 4s poll above only runs while open, and opening marks everything
  // seen). Slower (30s) + tab-paused to stay cheap; only runs when a conversation already exists,
  // so it never polls for an anonymous visitor who hasn't messaged.
  useEffect(() => {
    if (open || !session) return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadMessages();
    }, 30000);
    return () => window.clearInterval(id);
  }, [open, session, loadMessages]);

  // The id of a start whose answer was lost, sent again by the next start so it finds that conversation (0592).
  const startIdRef = useRef<KeptStartId | null>(null);
  // null when nothing answered. The id is kept until a start answers with its conversation (or it expires): a cut-off
  // answer, a 408 or a refusal after a lost answer can each follow a start that was made (cross-exam round 38, D2).
  const startConversation = useCallback(async (): Promise<Response | null> => {
    const requestId = startIdFor(startIdRef);
    return fetch("/api/care/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId }),
    }).catch(() => null);
  }, []);
  const ensureSession = useCallback(async (): Promise<StoredSession | null> => {
    if (session) return session;
    try {
      const res = await startConversation();
      if (!res) {
        setError("Couldn't reach the server.");
        return null;
      }
      if (!res.ok) {
        setError("Couldn't start a conversation. Please try again.");
        return null;
      }
      const data = (await res.json()) as StoredSession;
      startIdRef.current = null;
      saveSession(data);
      setSession(data);
      return data;
    } catch {
      setError("Couldn't reach the server.");
      return null;
    }
  }, [session, startConversation]);

  // ─── Phase 9 voice mode (shared hook) ──────────────────────
  // Per §A13 the voice loop lives in src/components/care/voice/
  // so this widget consumes the same logic as CareEmbeddedWidget.
  const {
    voiceMode,
    voicePhase,
    voiceTranscript,
    startCall,
    endCall,
    retryCall,
    permissionDeniedSteps,
  } = useVoiceMode({
    ensureSession,
    onCustomerMessageOptimistic: ({ tempId, body }) => {
      setMessages((prev) => [
        ...prev,
        {
          id: tempId,
          authorType: "customer",
          body,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    onMessagesReturned: (msgs) => {
      setMessages(
        msgs.map((m, i) => ({
          id: m.id ?? `msg-${i}`,
          authorType: m.authorType,
          body: m.body,
          createdAt: m.createdAt ?? new Date().toISOString(),
        }))
      );
    },
    onRemoveOptimistic: (tempId) => {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    },
    onError: setError,
    onNotice: setNotice,
    // Read from refs: the voice turn runs inside a recorder callback armed on an earlier render.
    copiesBefore: (conversationId, body) => (threadReadFor.current === conversationId ? copiesOf(messagesRef.current, body) : null),
    // Voice handoff: the hook already ended the call (a voice channel can't route to the
    // human); surface the capture card in the text view the customer drops back into.
    onHandoff: () => {
      setHandoffNeeded(true);
      setHandoffDismissed(false);
    },
  });

  // Reset the conversation. Ends any in-flight voice call, wipes
  // local state, and clears the stored session — the next message
  // the customer sends starts a brand-new conversation on the
  // server. The previous conversation row stays in the agent
  // inbox; we're just giving the customer a clean slate.
  const resetConversation = useCallback(() => {
    if (voiceMode) endCall();
    clearSession();
    setSession(null);
    sessionGen.current += 1;
    setMessages([]);
    setConversationClosed(false);
    setError(null);
    setNotice(null);
    // What the visitor typed and has not sent stays in the box for the fresh thread (supervisor round 30), and Send is
    // free for it: the new conversation does not hold those words (supervisor round 34: Send stayed off, unexplained).
    setUnsureBody(null);
    unsureCtx.current = null;
    // A fresh conversation is AI-first again — clear any handoff-card state.
    setHandoffNeeded(false);
    setHandoffDismissed(false);
    setHandoffError(null);
    setConcernDeferredNote(false);
    setHandedOff(false);
  }, [voiceMode, endCall]);

  // The server's answer to a send. Normally the full thread (replace). When the server saved the turn but could not
  // re-read the thread it returns only this turn's rows with partial:true — append those in place of the optimistic
  // bubble rather than blanking the history; the next poll restores the full thread.
  const applySent = (data: { messages?: Message[]; partial?: boolean }, tempId: string) => {
    const incoming = data.messages ?? [];
    if (data.partial) {
      setMessages((prev) => {
        const have = new Set(prev.map((m) => m.id));
        return [...prev.filter((m) => m.id !== tempId), ...incoming.filter((m) => !have.has(m.id))];
      });
    } else {
      setMessages(incoming);
    }
  };

  // Try again on a held message: reads the conversation for the send that lost its answer. Kept: the words leave the box
  // (anything typed after them stays) and the line says it is in; not there: Send is free for the same words; a failed
  // read keeps the hold, and the line says it still did not load (sweep 2026-12-25).
  const recheckHeld = async () => {
    const ctx = unsureCtx.current;
    const body = unsureBody;
    if (!ctx || !body) return;
    const { kept, messages: list } = await readBackSent<Message>(ctx.conversationId, ctx.sessionToken, body, ctx.before, ctx.pressedAt);
    if (unsureCtx.current !== ctx || sessionGen.current !== ctx.gen) return;
    if (kept === null) return;
    if (list) {
      setMessages(list);
      threadReadFor.current = ctx.conversationId;
    }
    unsureCtx.current = null;
    setUnsureBody(null);
    // In: said as a status; not there: an error line, as a send that failed is (sweep 2026-12-25).
    if (kept) {
      setError(null);
      setDraft((d) => dropHeld(d, body));
      setNotice(KEPT_NO_REPLY);
    } else setError(notSentLine());
  };

  const handleSend = async () => {
    const body = draft.trim();
    // Latch synchronously BEFORE the ensureSession await. `sending` state and
    // the cleared draft are both set only AFTER that await (a network round-
    // trip on the first message), so without this a double-click / Enter-mash
    // passes the guard twice and posts two duplicate customer messages.
    if (!body || sendingRef.current || heldIn(body, unsureBody)) return;
    sendingRef.current = true;
    setUnsureBody(null);
    unsureCtx.current = null;
    setError(null);
    setNotice(null);

    // No session yet: this send starts the conversation, so its thread is known to be empty.
    const startsConversation = session === null;
    const active = await ensureSession();
    if (!active) {
      sendingRef.current = false;
      return;
    }

    setDraft("");
    setSwitchedBody(null);
    setSending(true);
    setAiThinking(true);

    // Optimistic: drop the customer's message into the list
    // immediately so they see it land before the AI returns.
    const tempId = `temp-${Date.now()}`;
    const pressedAt = Date.now();
    const gen = sessionGen.current;
    const stale = () => sessionGen.current !== gen;
    // How many times these exact words were already in the thread, so a read-back can tell a new copy from an old one.
    const sameBefore = startsConversation || threadReadFor.current === active.conversationId ? copiesOf(messages, body) : null;
    // No answer, or a gateway page with no sentence: the message may have been saved before the reply ran out of time
    // (supervisor round 27: a 504 put the words back and invited a second send). The thread is read with the session
    // this send used; the words go back in the box only when the thread shows they were not kept.
    // The stale-session retry settles the same way, with the fresh session it sent on and no earlier copies (a new thread).
    // saved: the route said the words were saved (saidSaved), which holds even when the thread cannot be read back.
    const settleUnanswered = async (sent: StoredSession = active, before: number | null = sameBefore, saved = false) => {
      const { kept, messages: list } = await readBackSent<Message>(sent.conversationId, sent.sessionToken, body, before, pressedAt);
      if (stale()) {
        // A new conversation was started meanwhile: the old thread stays off screen, but words not known to be kept
        // come back in the box for the new one.
        if (!kept && !saved) {
          setDraft((d) => restoreUnsent(d, body));
          // Not held: the new conversation does not hold these words, so sending them there cannot repeat them in it.
          // Words that may be in the old one make Send a deliberate "Send anyway".
          if (kept === null) setSwitchedBody(body);
          setError(switchedUnsentLine(kept));
        }
        return;
      }
      if (list) threadReadFor.current = sent.conversationId;
      if (kept || saved) {
        if (list) setMessages(list);
        setNotice(KEPT_NO_REPLY);
        return;
      }
      // Not known to be kept: the thread as read (when it could be) replaces the optimistic copy, and the words go back.
      if (list) setMessages(list);
      else setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft((d) => restoreUnsent(d, body));
      // Not known: held behind the line with Try again, which says why Send waits; not there: said once, Send free.
      if (kept === null) {
        setUnsureBody(body);
        unsureCtx.current = { conversationId: sent.conversationId, sessionToken: sent.sessionToken, before, pressedAt, gen };
        return;
      }
      setError(unsentLine(kept));
    };
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        authorType: "customer",
        body,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await fetch(
        `/api/care/conversations/${active.conversationId}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-care-session": active.sessionToken,
          },
          body: JSON.stringify({ body }),
        }
      );
      if (stale()) {
        // Answered after a new conversation was started: a refusal puts the words back for the new one, and an answer
        // that may have landed is read back first (never dropped, supervisor round 31).
        if (!res.ok) {
          const j = await res.clone().json().catch(() => null);
          if (answerMayHaveLanded(res.status, j)) await settleUnanswered(active, sameBefore, saidSaved(j));
          else {
            setDraft((d) => restoreUnsent(d, body));
            setError(switchedUnsentLine(false));
          }
        }
        return;
      }
      if (!res.ok) {
        // Log the actual status + body so the founder can see
        // WHY Jeff failed when triaging from the DevTools console
        // instead of just "Couldn't send."
        try {
          const errBody = await res.clone().text();
          // eslint-disable-next-line no-console
          console.error(
            `[care-widget] POST /messages → ${res.status}: ${errBody.slice(0, 400)}`
          );
        } catch {
          // eslint-disable-next-line no-console
          console.error(`[care-widget] POST /messages → ${res.status} (no body)`);
        }
        // (410 handled below alongside the in-banner detail.)
        // Stale-session recovery: a 401 (token rejected) or 404
        // (conversation gone) means the localStorage session
        // points at something the server no longer recognises.
        // Wipe it, start a fresh conversation, and re-send the
        // message inline so the customer sees their text land
        // instead of "Couldn't send". This is the single most
        // common Jeff failure mode: a developer wiped the DB or
        // the conversation was archived out from under a long-
        // lived browser tab.
        // Capture the original response's error info BEFORE the
        // recovery branch consumes the body. We surface this to
        // the user no matter which path runs.
        let initialErrorString = `HTTP ${res.status}`;
        // What the visitor reads: the route's own sentence, never a status code or a `detail` (review 2026-12-15).
        let customerError = "Couldn't send. Please try again.";
        let errBodyJson: unknown = null;
        try {
          const errJson = await res.clone().json();
          errBodyJson = errJson;
          const e = errJson?.error ?? null;
          const d = errJson?.detail ?? null;
          if (typeof e === "string" || typeof d === "string") {
            initialErrorString = `${res.status} ${[e, d].filter(Boolean).join(" — ").slice(0, 220)}`;
          }
          if (typeof e === "string" && e.trim()) customerError = e.trim().slice(0, 200);
        } catch {
          /* response wasn't JSON */
        }
        if (answerMayHaveLanded(res.status, errBodyJson)) {
          // eslint-disable-next-line no-console
          console.error(`[care-widget] send unanswered: ${initialErrorString}`);
          await settleUnanswered(active, sameBefore, saidSaved(errBodyJson));
          return;
        }
        // Stale-session recovery: a 401 (token rejected) or 404
        // (conversation gone) means the localStorage session
        // points at something the server no longer recognises.
        let recoveryError: string | null = null;
        // The fresh conversation the retry is sent on, once there is one: a retry with no answer is settled against it.
        let fresh: StoredSession | null = null;
        if (res.status === 401 || res.status === 404) {
          // The first sentence was about the old conversation, which is now replaced: the banner says what happened to
          // the retry instead, or the plain line (cross-exam round 29).
          customerError = "Couldn't send. Please try again.";
          const said = (j: { error?: unknown } | null) => {
            if (typeof j?.error === "string" && j.error.trim()) customerError = j.error.trim().slice(0, 200);
          };
          clearSession();
          setSession(null);
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
          try {
            const sessRes = await startConversation();
            if (!sessRes) throw new Error("no answer from POST /conversations");
            if (sessRes.ok) {
              const started = (await sessRes.json()) as StoredSession;
              startIdRef.current = null;
              fresh = started;
              saveSession(started);
              setSession(started);
              const retry = await fetch(
                `/api/care/conversations/${started.conversationId}/messages`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "x-care-session": started.sessionToken,
                  },
                  body: JSON.stringify({ body }),
                }
              );
              if (retry.ok) {
                // Saved, even if the answer was cut off: the message stays on screen and the next poll brings the
                // reply (2026-12-24). Before, a cut-off answer read as "Couldn't reach the server" and put the
                // words back, so the customer sent them twice.
                const data = await retry.json().catch(() => null);
                if (stale()) return;
                if (data && typeof data === "object") applySent(data, tempId);
                return;
              }
              // Recovery's retry also failed — capture its
              // status + body so we surface the real cause.
              const retryJson = (await retry.clone().json().catch(() => null)) as { error?: unknown; detail?: unknown } | null;
              // A gateway page or a timeout with no sentence can come after the words were saved: the same rule as the
              // first send (CLAUDE.md §2.2), settled by reading the fresh thread, never by putting the words back blind.
              if (answerMayHaveLanded(retry.status, retryJson)) {
                // eslint-disable-next-line no-console
                console.error(`[care-widget] send failed: ${initialErrorString} · recovery POST /messages → ${retry.status} unanswered`);
                await settleUnanswered(started, 0, saidSaved(retryJson));
                return;
              }
              said(retryJson);
              recoveryError = `recovery POST /messages → ${retry.status} ${[retryJson?.error, retryJson?.detail].filter(Boolean).join(" — ").slice(0, 220)}`.trim();
            } else {
              try {
                const sessJson = await sessRes.clone().json();
                said(sessJson);
                recoveryError = `recovery POST /conversations → ${sessRes.status} ${[sessJson?.error, sessJson?.detail].filter(Boolean).join(" — ").slice(0, 220)}`;
              } catch {
                recoveryError = `recovery POST /conversations → ${sessRes.status}`;
              }
            }
          } catch (err) {
            recoveryError = `recovery threw: ${err instanceof Error ? err.message : String(err)}`;
            // No answer to the retry itself: the words may be in the fresh thread. Read it before putting them back.
            if (fresh) {
              // eslint-disable-next-line no-console
              console.error(`[care-widget] send failed: ${initialErrorString} · ${recoveryError}`);
              await settleUnanswered(fresh, 0);
              return;
            }
          }
        }
        if (res.status === 410) {
          setConversationClosed(true);
        }
        // The status, the route's detail and the recovery's outcome are diagnostics: they go to the console, where
        // the founder triages from. The banner is read by a member of the public — on the marketing site, often a
        // prospective client — so it carries one plain sentence (review 2026-12-15; the embedded widget already did).
        // eslint-disable-next-line no-console
        console.error(`[care-widget] send failed: ${recoveryError ? `${initialErrorString} · ${recoveryError}` : initialErrorString}`);
        setError(customerError);
        // Remove the optimistic message AND restore the draft so the customer
        // can retry without re-typing — losing a member of the public's message
        // on a transient failure is a real support-experience gap.
        setDraft((d) => restoreUnsent(d, body));
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        return;
      }
      // The message was saved (2026-12-24): an answer cut off on the way back reads the conversation again instead of
      // saying the server could not be reached and putting the words back for a second send.
      const data = await res.json().catch(() => null);
      // A send that settles after "Start new conversation" leaves the new thread alone, as the embedded widget does: the
      // cut-off branch read the OLD session back onto the new conversation (cross-exam round 30, A21).
      if (stale()) return;
      if (!data || typeof data !== "object") {
        void loadMessages();
        return;
      }
      // Replace optimistic + AI reply with the server's canonical list.
      applySent(data, tempId);
      if (data.businessType) setBusinessType(data.businessType as BusinessType);
      // Jeff just handed off → surface the capture card (unless already dismissed).
      if (data.handoff) {
        setHandoffNeeded(true);
        setHandoffDismissed(false);
      }
      if (typeof data.aiResponding === "boolean") setHandedOff(data.aiResponding === false);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[care-widget] send failed:", err);
      await settleUnanswered();
    } finally {
      sendingRef.current = false;
      setSending(false);
      setAiThinking(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  // Submit the handoff capture card (0188). Best-effort: on success the card disappears
  // and the thread reloads (so the customer sees the system notice); on failure we keep
  // the card up with an inline error so they can retry — never a dead end.
  const submitHandoff = async (payload: HandoffCardPayload) => {
    if (!session || handoffSubmitting) return;
    setHandoffSubmitting(true);
    setHandoffError(null);
    try {
      const res = await fetch(
        `/api/care/conversations/${session.conversationId}/handoff`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-care-session": session.sessionToken,
          },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        setHandoffError(j?.error ?? "Couldn't save those details. Please try again.");
        return;
      }
      // Audit F1 (A34 #2 / §3.4): if the server couldn't persist the concern (pre-0188
      // window), be HONEST to the customer instead of implying it was captured.
      const j = await res.json().catch(() => null);
      setConcernDeferredNote(Boolean(j?.concernDeferred));
      setHandoffNeeded(false);
      setHandoffDismissed(true);
      void loadMessages();
    } catch {
      setHandoffError("Couldn't reach the server.");
    } finally {
      setHandoffSubmitting(false);
    }
  };

  if (hiddenHere) return null;

  return (
    <>
      {confirmDialog}
      {/* Floating bubble button — closed state */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open support chat"
          title="Talk to us"
          className="fixed bottom-[calc(1rem+var(--update-banner-h,0px))] right-4 z-[55] flex items-center justify-center w-14 h-14 rounded-full bg-ember-400 hover:bg-ember-500 text-[#09090B] shadow-glow-ember transition-all hover:scale-105 mb-[env(safe-area-inset-bottom)]"
        >
          <MessageCircle className="w-6 h-6" aria-hidden />
          {messages.some(
            (m) => m.authorType !== "customer" && !messageWasSeen(m, lastViewedAt)
          ) && (
            <span
              aria-hidden
              className="absolute top-0 right-0 w-3 h-3 bg-red-500 border-2 border-base rounded-full"
            />
          )}
        </button>
      )}

      {/* Expanded chat panel */}
      {open && (
        // 100dvh (dynamic viewport height) shrinks when the mobile
        // keyboard opens — without this, the panel height stayed at
        // 100vh and pushed the composer off-screen behind the
        // keyboard.
        <div className="fixed bottom-[calc(1rem+var(--update-banner-h,0px))] right-4 z-[55] w-[min(380px,calc(100vw-2rem))] h-[min(560px,calc(100dvh-2rem-var(--update-banner-h,0px)))] bg-base border border-default rounded-2xl shadow-2xl flex flex-col overflow-hidden mb-[env(safe-area-inset-bottom)]">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-default bg-surface/60">
            <div>
              <p className="text-sm font-semibold text-primary">
                We&apos;re here to help
              </p>
              <p className="text-[11px] text-muted">
                Typical reply: a few seconds
              </p>
            </div>
            <div className="flex items-center gap-1">
              {/* Reset — start a fresh conversation. Only shown
                  when there's an existing session; nothing to
                  reset on a brand-new widget open. Confirm-on-
                  click so the customer doesn't lose their thread
                  to a fat-finger. */}
              {session && (
                <button
                  type="button"
                  onClick={async () => {
                    // In the widget's own dialog: inside a customer's site, the browser's box read "elostate.com says…".
                    if (
                      await confirm({
                        title: "Start a new conversation?",
                        description: "Your current one stays with our team; you'll be talking on a fresh thread.",
                        confirmLabel: "Start new",
                      })
                    ) {
                      resetConversation();
                    }
                  }}
                  aria-label="Start a new conversation"
                  title="Start a new conversation"
                  className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-surface-raised"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  // L2.2 fix: ending any active voice call when
                  // the widget closes. Without this, the mic stays
                  // live until the page unloads — a real privacy
                  // gap (customer thinks they closed the chat, but
                  // their mic is still streaming).
                  if (voiceMode) endCall();
                  setOpen(false);
                }}
                aria-label="Close chat"
                className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-surface-raised"
              >
                <X className="w-4 h-4" aria-hidden />
              </button>
            </div>
          </div>

          {/* Message stream */}
          {/* a11y: role=log + polite live region so a customer's screen reader
              announces incoming agent/AI replies. Single conversation per widget
              (no inbox-switch chatter), and SRs announce only ADDITIONS to a live
              region, not its initial content — so opening the chat doesn't read the
              whole history. */}
          <div
            ref={scrollRef}
            role="log"
            aria-live="polite"
            aria-label="Support conversation"
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
          >
            {messages.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full text-center px-4">
                <div className="w-12 h-12 rounded-full bg-ember-400/15 flex items-center justify-center mb-3">
                  <MessageCircle
                    className="w-5 h-5 text-brand"
                    aria-hidden
                  />
                </div>
                <p className="text-sm font-medium text-primary mb-1">
                  Hi, my name is Jeff.
                </p>
                <p className="text-xs text-secondary leading-relaxed max-w-[260px]">
                  Ask anything — pricing, how it works, whether
                  we&apos;re a fit. A real person sees these too.
                </p>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                sessionToken={session?.sessionToken}
                conversationId={session?.conversationId}
              />
            ))}
            {aiThinking && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
                Thinking…
              </div>
            )}
          </div>

          {/* Error banner — role=alert so a screen-reader customer HEARS why a
              send failed (the message container's role=log is separate). */}
          {notice && !shownError && (
            <div role="status" className="px-4 py-2 text-[11px] text-secondary border-t border-default bg-surface/40">
              {notice}
            </div>
          )}
          {shownError && (
            <div
              role="alert"
              className="px-4 py-2 text-[11px] text-red-700 dark:text-red-400 border-t border-red-500/30 bg-red-500/5"
            >
              {shownError}
            </div>
          )}
          {/* Whenever Send is held a line says why, as the team chat does: the first part held, or the words alone once
              the error line has gone (supervisor rounds 33 and 34: Send stayed off with nothing saying why). */}
          {held && (
            <LoadFailedLine onRetry={recheckHeld} className="px-4 py-2 text-[11px] text-secondary border-t border-default bg-surface/40">
              {heldNote(heldIn(draft, unsureBody)!, "message", "the conversation")}
            </LoadFailedLine>
          )}

          {/* Standing "waiting for an agent" indicator (§1.5.2): once handed off and the
              card is done, keep the customer oriented until a human actually replies — the
              one-time notice scrolls away, this doesn't. Hides as soon as an agent message
              lands (they're now in a live conversation) or if the card is still showing. */}
          {handedOff &&
            !conversationClosed &&
            !(handoffNeeded && !handoffDismissed) &&
            !messages.some((m) => m.authorType === "agent") && (
              <div className="mx-4 my-2 flex items-center gap-2 rounded-lg border border-default bg-surface/50 px-3 py-2 text-[11px] text-secondary">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ember-400/60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-ember-400" />
                </span>
                A member of our team will reply right here — you&apos;ll see it as soon as they do.
              </div>
            )}

          {/* F1 (A34/§3.4): honest note when the concern couldn't be persisted yet.
              Only appears in the pre-0188 window; name/email still reached the agent. */}
          {concernDeferredNote && !conversationClosed && (
            <div className="mx-4 my-2 rounded-lg border border-default bg-surface/50 px-3 py-2 text-[11px] text-secondary">
              Thanks — we&apos;ve got your details. We couldn&apos;t attach your specific
              concern just now, but a teammate will follow up on it.
            </div>
          )}

          {/* Handoff capture card (0188) — appears when Jeff hands off to a human.
              Sits above the composer so the customer can still type while it's open. */}
          {handoffNeeded && !handoffDismissed && !conversationClosed && (
            <HandoffCard
              businessType={businessType}
              submitting={handoffSubmitting}
              error={handoffError}
              onSubmit={submitHandoff}
              onSkip={() => setHandoffDismissed(true)}
            />
          )}

          {/* Closed banner */}
          {conversationClosed && (
            <div className="px-4 py-2 text-[11px] text-secondary border-t border-default bg-surface/40">
              This conversation is closed.{" "}
              <button
                type="button"
                onClick={() => {
                  clearSession();
                  setSession(null);
                  sessionGen.current += 1;
                  setMessages([]);
                  setConversationClosed(false);
                }}
                className="text-brand underline"
              >
                Start a new one
              </button>
              .
            </div>
          )}

          {/* Composer — text mode OR call mode (Phase 9). */}
          {!conversationClosed &&
            (voiceMode ? (
              <VoiceSurface
                phase={voicePhase}
                accent="#FACC15"
                transcript={voiceTranscript}
                permissionDeniedSteps={permissionDeniedSteps}
                onRetry={() => void retryCall()}
                onEnd={endCall}
              />
            ) : (
              <LearningHint
                as="block"
                category="C.A.R.E · Chat Widget"
                title="The message composer"
                whatItIs="The box where a visitor types to Jeff, attaches an image or PDF, or switches to a live voice call. Enter sends; Shift+Enter adds a line."
                why="Support tools usually gate the first message behind a form — 'describe your issue in 200 characters,' pick a category, leave an email. Every field is a place a visitor abandons. This composer asks for nothing but the message, so the conversation starts before the friction can end it."
                how="Type and press Enter. Attach a file with the paperclip if a screenshot explains it faster than words. Tap the phone to talk instead of type. Your thread is remembered on this device, so navigating the site doesn't lose it."
                principle="The cheapest way to lose a customer's question is to make them fill out a form to ask it."
              >
              <div className="border-t border-default p-3 flex items-end gap-2 bg-surface/40">
                <textarea
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={handleKey}
                  placeholder="Type a message…"
                  aria-label="Type your message"
                  rows={1}
                  disabled={sending}
                  className="flex-1 min-w-0 bg-base border border-default rounded-lg px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-strong resize-none max-h-32"
                />
                {/* Asset System v1 — customer-side upload.
                    10 MB cap, images + PDF only. Auto-classified
                    to this conversation. */}
                <CustomerUploadButton
                  sessionToken={session?.sessionToken ?? null}
                  conversationId={session?.conversationId ?? null}
                  onUploaded={() => {
                    void loadMessages();
                  }}
                  onError={setError}
                />
                {/* "Call Jeff" — customer opt-in to phone-call
                    mode. Click starts a continuous conversation
                    (hands-free, VAD-driven turns). */}
                <button
                  type="button"
                  onClick={() => void startCall()}
                  aria-label="Call Jeff"
                  title="Call Jeff — real-time voice conversation"
                  className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-default hover:border-strong text-muted hover:text-primary"
                >
                  <Phone className="w-4 h-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={sending || held || !draft.trim()}
                  aria-label={sendAnyway ? "Send anyway" : "Send message"}
                  className={`shrink-0 h-9 flex items-center justify-center rounded-lg bg-ember-400 hover:bg-ember-500 disabled:opacity-40 disabled:cursor-not-allowed text-[#09090B] transition-colors ${sendAnyway ? "px-3 text-xs font-semibold" : "w-9"}`}
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                  ) : sendAnyway ? (
                    "Send anyway"
                  ) : (
                    <Send className="w-4 h-4" aria-hidden />
                  )}
                </button>
              </div>
              </LearningHint>
            ))}
        </div>
      )}
    </>
  );
}

function MessageBubble({
  message,
  sessionToken,
  conversationId,
}: {
  message: Message;
  sessionToken?: string | null;
  conversationId?: string | null;
}) {
  const isCustomer = message.authorType === "customer";
  const isSystem = message.authorType === "system";

  if (isSystem) {
    return (
      <div className="text-center text-[10px] text-muted italic py-1">
        {message.body}
      </div>
    );
  }

  const isAttachment = message.kind === "attachment" && !!message.mediaUrl;

  return (
    <div
      className={`flex ${isCustomer ? "justify-end" : "justify-start"}`}
    >
      <div
        className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
          isCustomer
            ? "bg-ember-400 text-[#09090B] rounded-br-sm"
            : "bg-surface text-primary border border-default rounded-bl-sm"
        }`}
      >
        {isAttachment ? (
          <CustomerAttachmentBubble
            message={message}
            sessionToken={sessionToken ?? null}
            conversationId={conversationId ?? null}
            isCustomer={isCustomer}
          />
        ) : (
          message.body
        )}
      </div>
    </div>
  );
}

function CustomerAttachmentBubble({
  message,
  sessionToken,
  conversationId,
  isCustomer,
}: {
  message: Message;
  sessionToken: string | null;
  conversationId: string | null;
  isCustomer: boolean;
}) {
  const SCHEME = "assets-v1://";
  const fileId =
    message.mediaUrl && message.mediaUrl.startsWith(SCHEME)
      ? message.mediaUrl.slice(SCHEME.length)
      : null;
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [title, setTitle] = useState<string>(message.body);
  const [mimeType, setMimeType] = useState<string>(message.mediaType ?? "");
  const [loading, setLoading] = useState(true);
  // The file's link could not be fetched: said, with Try again (2026-12-24). Before, the customer saw only the file's
  // name, with no download and no word, and no answer was an unhandled rejection.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!fileId || !sessionToken || !conversationId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setFailed(false);
    setLoading(true);
    void (async () => {
      try {
        const res = await fetch(
          `/api/care/conversations/${conversationId}/file/${fileId}`,
          { headers: { "x-care-session": sessionToken } }
        );
        const data = res.ok
          ? ((await res.json().catch(() => null)) as { downloadUrl?: string | null; title?: string; mimeType?: string } | null)
          : null;
        if (cancelled) return;
        if (!data || !data.downloadUrl) {
          setFailed(true);
          return;
        }
        setDownloadUrl(data.downloadUrl);
        if (data.title) setTitle(data.title);
        if (data.mimeType) setMimeType(data.mimeType);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileId, sessionToken, conversationId, attempt]);

  const isImage = mimeType.startsWith("image/");

  return (
    <div className={`flex flex-col gap-1 ${isCustomer ? "items-end" : ""}`}>
      <div className="flex items-center gap-1.5 text-xs">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 17.93 8.8L9.41 17.32a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
        <span className="font-medium">{title}</span>
      </div>
      {isImage && downloadUrl && (
        <a href={downloadUrl} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={downloadUrl}
            alt={title}
            className="max-h-40 rounded-md object-contain bg-base/40"
            loading="lazy"
          />
        </a>
      )}
      {!loading && downloadUrl && !isImage && (
        <a
          href={downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] underline"
        >
          Download
        </a>
      )}
      {!loading && failed && !downloadUrl && (
        <p role="status" className="text-[11px] opacity-80">
          Couldn&apos;t open this file.{" "}
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="underline">
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

// Read-receipt (customer side): a non-customer message counts as "seen" once the customer has
// viewed the conversation (widget open) at or after that message arrived. lastViewedAt is a ms
// timestamp; 0 = never viewed → everything unseen. Client-only — this is the CUSTOMER's own
// unread indicator (the red dot on the collapsed bubble), no server round-trip needed.
function messageWasSeen(m: Message, lastViewedAt: number): boolean {
  return Date.parse(m.createdAt) <= lastViewedAt;
}


/**
 * Customer-side upload button — inline in the widget composer.
 * Authenticated by the widget's session token (NOT user auth).
 * 10 MB cap, images + PDF only enforced server-side in
 * /api/care/conversations/[id]/upload.
 */
/** A file whose finalize got no answer may already be in the thread; the thread is read again so the visitor can see. */
const UPLOAD_MAY_HAVE_POSTED = "The server did not answer, so your file may have been added. Check the conversation before sending it again.";

function CustomerUploadButton({
  sessionToken,
  conversationId,
  onUploaded,
  onError,
}: {
  sessionToken: string | null;
  conversationId: string | null;
  onUploaded: () => void;
  /** A failed upload is said in the chat's error banner: as a tooltip only, a phone visitor never saw it (review 2026-12-15). */
  onError: (message: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Synchronous re-entrancy latch (recording-upload F7 lesson): the `uploading`
  // button-disable lands a render late, so a second pick could mint a second signed
  // upload + finalize. Checked/set before the first await, released in finally.
  const uploadingRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErrState] = useState<string | null>(null);
  const setErr = (m: string | null) => {
    setErrState(m);
    onError(m);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !sessionToken || !conversationId)
      return;
    const f = files[0];
    if (!f) return;
    if (uploadingRef.current) return; // latch before the first await — no double-spend
    uploadingRef.current = true;
    setErr(null);
    setUploading(true);
    let finalizing = false;
    try {
      // 1. Mint a signed upload target — the server validates the conversation,
      //    size, and type up front. The bytes never pass through this request, so a
      //    5–10 MB phone photo / scanned PDF uploads where the old through-function
      //    path silently failed at the ~4.5 MB Vercel body limit.
      const signRes = await fetch(
        `/api/care/conversations/${conversationId}/upload/sign`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-care-session": sessionToken,
          },
          body: JSON.stringify({
            filename: f.name,
            sizeBytes: f.size,
            mimeType: f.type || "application/octet-stream",
          }),
        }
      );
      if (!signRes.ok) {
        const data = await signRes.json().catch(() => null);
        setErr(data?.error ?? "Upload failed — please try again.");
        return;
      }
      const { bucket, storagePath, token } = await signRes.json();
      // 2. Upload the bytes DIRECT to Storage via the signed token (anon client is
      //    fine — the token authorizes this one object, no visitor session needed).
      //    Loaded on demand: the widget is in the root layout, and only an upload needs the ~230 KB client.
      const { createClient } = await import("@/lib/supabase/client");
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from(bucket)
        .uploadToSignedUrl(storagePath, token, f);
      if (upErr) {
        setErr("Upload failed — please try again.");
        return;
      }
      // 3. Finalize: the server re-reads the REAL stored object (untrusted client
      //    size/type) and attaches it to the conversation. From here a lost answer may hide a posted file.
      finalizing = true;
      const res = await fetch(
        `/api/care/conversations/${conversationId}/upload`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-care-session": sessionToken,
          },
          body: JSON.stringify({ storagePath, filename: f.name }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        // A gateway page with no sentence can come after the file was posted to the thread: the thread is read again
        // and the line says to check, as the agent's uploader does (cross-exam round 29, A21; CLAUDE.md §2.2).
        if (answerMayHaveLanded(res.status, data)) {
          setErr(UPLOAD_MAY_HAVE_POSTED);
          onUploaded();
          return;
        }
        setErr(data?.error ?? "Upload failed — please try again.");
        return;
      }
      onUploaded();
    } catch (e) {
      // A visitor reads this: a plain sentence, the cause to the console (review 2026-12-15).
      // eslint-disable-next-line no-console
      console.error("[care-widget] upload failed:", e);
      if (finalizing) {
        setErr(UPLOAD_MAY_HAVE_POSTED);
        onUploaded();
      } else setErr("Couldn't reach the server. Please try again.");
    } finally {
      uploadingRef.current = false;
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={uploading || !sessionToken}
        aria-label="Attach a file"
        title={err ?? "Attach an image or PDF (10 MB max)"}
        className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-default hover:border-strong text-muted hover:text-primary disabled:opacity-40"
      >
        {uploading ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 17.93 8.8L9.41 17.32a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
    </>
  );
}
