"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/ui/usePromptDialog";
import { Loader2, MessageCircle, Phone, RotateCcw, Send, X } from "lucide-react";
import { VoiceSurface } from "./voice/VoiceSurface";
import { useVoiceMode } from "./voice/useVoiceMode";
import { LearningHint } from "@/components/learning/LearningHint";
import { HandoffCard, type HandoffCardPayload } from "./HandoffCard";
import { DEFAULT_BUSINESS_TYPE, type BusinessType } from "@/lib/care/handoverTopics";
import { WIDGET_HOST_HEADER, embeddingSiteOrigin } from "@/lib/care/widgetCaller";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { copiesOf, readBackSent, unsentLine, switchedUnsentLine, restoreUnsent, KEPT_NO_REPLY, saidSaved, heldIn, heldNote, dropHeld, notSentLine } from "@/lib/care/sendReadBack";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { startIdFor, type KeptStartId } from "@/lib/care/startRequestId";

/** The site this widget is embedded on, for the server allowed-list check (widgetCaller.ts). */
function hostHeader(): Record<string, string> {
  const h = embeddingSiteOrigin();
  return h ? { [WIDGET_HOST_HEADER]: h } : {};
}

/**
 * Embedded C.A.R.E widget — runs inside the iframe served at
 * /widget/care/[embedToken]. Different from the dashboard-side
 * CareChatWidget in two ways:
 *
 *   1. Loads tenant config (color, greeting, position) from
 *      /api/care/widget/bootstrap on mount. Falls back to ELOSTATE
 *      defaults if bootstrap fails so the visitor isn't left
 *      with a broken white square.
 *
 *   2. Communicates with the host page via postMessage so the
 *      host can resize the iframe when the widget expands or
 *      collapses. Without this, the iframe stays 60x60 forever
 *      and the chat panel is invisible.
 *
 * The embed token is captured at SSR time so we can pass it on
 * every API call without trusting URL parsing on the client.
 */

const STORAGE_KEY_BASE = "care-widget-session";

// localStorage throws in Safari private mode / disabled storage / quota-exceeded — and this widget runs
// EMBEDDED on external customer sites, so it hits many browser configs. Wrap every access so a storage
// failure degrades to an in-memory/ephemeral session for the page load instead of crashing the widget.
const safeLS = {
  get(key: string): string | null {
    try {
      return typeof window === "undefined" ? null : window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      if (typeof window !== "undefined") window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable — session just won't persist */
    }
  },
  remove(key: string): void {
    try {
      if (typeof window !== "undefined") window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable — nothing to clear */
    }
  },
};

type WidgetConfig = {
  color: string;
  greeting: string;
  subtitle: string;
  position: "bottom-right" | "bottom-left";
  logoUrl: string | null;
  displayName: string | null;
  /** Per-tenant agent name. Default 'Jeff' if bootstrap omits. */
  aiName: string;
  /** Handover capture (0188) — drives the concern-topic list + order field on the card. */
  businessType: BusinessType;
};

type StoredSession = {
  conversationId: string;
  sessionToken: string;
};

type Message = {
  id: string;
  authorType: "customer" | "ai" | "agent" | "system";
  body: string;
  createdAt: string;
};

const DEFAULT_CONFIG: WidgetConfig = {
  color: "#FACC15",
  greeting: "We're here to help",
  subtitle: "Typical reply: a few seconds",
  position: "bottom-right",
  logoUrl: null,
  displayName: null,
  aiName: "Jeff",
  businessType: DEFAULT_BUSINESS_TYPE,
};

export function CareEmbeddedWidget({ embedToken }: { embedToken: string }) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [config, setConfig] = useState<WidgetConfig>(DEFAULT_CONFIG);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  // Whether a config ever loaded. A later reload (focus / 5-min) that fails for a passing reason keeps the working
  // widget (audit 2026-12-15): it used to replace the whole chat with an error box, mid-conversation, until a later
  // reload succeeded. Only a first load, or a real refusal (origin, unknown tenant), shows the error.
  const loadedRef = useRef(false);

  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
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
  const [error, setError] = useState<string | null>(null);
  // The line naming Send anyway goes once the words are changed and the button is the plain Send again (supervisor round 37).
  const shownError = error === switchedUnsentLine(null) && !sendAnyway ? null : error;
  // A send whose words were kept but whose reply never came: said, not an error (KEPT_NO_REPLY).
  const [notice, setNotice] = useState<string | null>(null);
  // Handover capture (0188) — the card shown when Jeff hands off to a human.
  const [handoffNeeded, setHandoffNeeded] = useState(false);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [handoffSubmitting, setHandoffSubmitting] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  // F1 (A34/§3.4): true when the server couldn't persist the concern (pre-0188 window).
  const [concernDeferredNote, setConcernDeferredNote] = useState(false);
  // Proactive (§1.5.2): handed off to a human — drives the standing "an agent will reply"
  // indicator so the customer isn't left in silence after the one-time notice scrolls away.
  const [handedOff, setHandedOff] = useState(false);
  // Read-receipt (A21 parity with CareChatWidget): when the customer last viewed the
  // conversation (ms). Drives the unread dot on the collapsed bubble.
  const [lastViewedAt, setLastViewedAt] = useState<number>(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // ─── Phase 9 voice mode (shared hook) ──────────────────────
  // Per §A13 the voice loop lives in src/components/care/voice/
  // so adding a third widget surface later means import, not
  // copy-paste.

  const storageKey = `${STORAGE_KEY_BASE}:${embedToken}`;

  // Tell the host page to resize the iframe when our open state
  // changes. Host script listens for these messages and adjusts.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.parent?.postMessage(
      { type: "care:widget:size", open },
      "*"
    );
  }, [open]);

  // ─── Live Monitor presence (0192) ──────────────────────────
  // Anonymous, per-session visitor id (founder decision 2026-07-24:
  // presence-only, no PII). Stored per-embedToken so a returning
  // visitor keeps one identity for the browser session rather than
  // spawning a new presence row on every reload.
  const [visitorId, setVisitorId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = `care-widget-visitor:${embedToken}`;
    let v = safeLS.get(key);
    if (!v) {
      v =
        window.crypto?.randomUUID?.() ??
        `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
      safeLS.set(key, v);
    }
    setVisitorId(v);
  }, [embedToken]);

  // Audit A4 (2026-07-24): the host script (public/care-widget.js) posts the current host page
  // (on load + SPA navigation), which is more accurate than document.referrer (load-time only).
  // Held in a ref so updates don't reset the heartbeat interval. Only accepted from our parent.
  const hostPageRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const d = e.data;
      if (!d || d.type !== "care:host:page" || typeof d.url !== "string") return;
      hostPageRef.current = d.url.slice(0, 512);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Heartbeat while the widget is mounted so the tenant's Live Monitor
  // sees this visitor + the host page they're on. Best-effort: a failed
  // beat never touches the chat. The iframe can only learn the host page
  // from document.referrer (its own URL is the widget route), so page is
  // the referring host URL — accurate on load, and the honest limit is
  // that host SPA route changes aren't seen without a host-script signal.
  useEffect(() => {
    if (!visitorId || typeof window === "undefined") return;
    let cancelled = false;
    const beat = () => {
      void fetch("/api/care/widget/presence", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...hostHeader(),
          ...(session?.sessionToken ? { "x-care-session": session.sessionToken } : {}),
        },
        body: JSON.stringify({
          token: embedToken,
          visitorId,
          // Prefer the host-reported page (accurate on SPA nav); fall back to referrer.
          page: hostPageRef.current || document.referrer || null,
          conversationId: session?.conversationId ?? null,
        }),
        keepalive: true,
      }).catch(() => {
        /* best-effort presence */
      });
    };
    beat();
    const id = window.setInterval(() => {
      if (!cancelled) beat();
    }, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [visitorId, embedToken, session?.conversationId, session?.sessionToken]);

  // Bootstrap + refresh config from the server.
  //
  // L3.1 fix: previously this was a mount-only fetch — if the
  // tenant operator changed the widget greeting / color / etc
  // while a customer had the widget open, the customer kept
  // seeing the OLD config until they reloaded the page.
  // (The AI personality side updates automatically because
  // ai_product_context is read server-side at every /messages
  // call. The widget's visual config was the gap.)
  //
  // Three refresh triggers:
  //   - Initial mount (unchanged)
  //   - Window focus (customer came back from another tab,
  //     potentially after the operator changed settings)
  //   - 5-minute interval as backstop for long-lived sessions
  //     where the customer never refocuses the tab
  const loadConfig = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/care/widget/bootstrap?token=${encodeURIComponent(embedToken)}`,
        { headers: hostHeader() }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.widget) {
          setConfig({ ...DEFAULT_CONFIG, ...data.widget });
          loadedRef.current = true;
          // A later reload (focus / 5-min interval) that succeeds clears an earlier transient failure.
          setBootstrapError(null);
        }
      } else {
        const data = await res.json().catch(() => ({}));
        if (data.reason === "origin_rejected") setBootstrapError("This domain isn't authorized for this widget.");
        else if (data.reason === "tenant_unknown") setBootstrapError("Widget config not found.");
        // The business has paused its chat: not something a retry fixes, so don't promise one (review 2026-12-21).
        else if (data.reason === "tenant_inactive") setBootstrapError("Chat isn't available right now.");
        else if (!loadedRef.current) setBootstrapError("Couldn't load the widget. It will retry shortly.");
      }
    } catch {
      if (!loadedRef.current) setBootstrapError("Couldn't reach the server.");
    } finally {
      setBootstrapped(true);
    }
  }, [embedToken]);
  useEffect(() => {
    void loadConfig();
    const onFocus = () => {
      void loadConfig();
    };
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(loadConfig, 5 * 60 * 1000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [loadConfig]);

  // Restore session from localStorage.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = safeLS.get(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredSession;
        if (parsed.conversationId && parsed.sessionToken) {
          setSession(parsed);
        }
      }
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, aiThinking]);

  // The conversation whose thread this widget has read at least once. Until then the on-screen list is not the thread,
  // so a send's read-back cannot tell an earlier copy of the same words from this one (sendReadBack.ts). Same as the
  // site chat widget (A21).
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
        { headers: { "x-care-session": session.sessionToken } }
      );
      if (!res.ok) {
        if (res.status === 404 || res.status === 410) {
          safeLS.remove(storageKey);
          setSession(null);
          setMessages([]);
        }
        return;
      }
      const data = await res.json();
      setMessages(data.messages ?? []);
      if (Array.isArray(data.messages)) threadReadFor.current = session.conversationId;
      if (data.handoffCaptureNeeded) setHandoffNeeded(true);
      if (typeof data.conversation?.aiResponding === "boolean") {
        setHandedOff(data.conversation.aiResponding === false);
      }
    } catch {
      /* ignore */
    }
  }, [session, storageKey]);

  useEffect(() => {
    if (open && session) void loadMessages();
  }, [open, session, loadMessages]);

  // Polling — until S7 wires Supabase realtime, this is what makes
  // an agent reply land in the customer's open widget without a
  // refresh. 4s while the panel is open and the customer isn't
  // mid-send. Pauses when the tab is hidden. loadMessages already
  // handles 404/410 (deleted-server-side) by clearing local state.
  const sendingRef = useRef(false);
  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);
  useEffect(() => {
    if (!open || !session) return;
    const tick = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (sendingRef.current) return;
      void loadMessages();
    };
    const id = window.setInterval(tick, 4000);
    return () => window.clearInterval(id);
  }, [open, session, loadMessages]);

  // ─── Read-receipt (A21 parity with CareChatWidget) ─────────
  // Restore last-viewed on mount so a returning visitor who already read a reply doesn't see a
  // false unread dot.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = safeLS.get(`care-widget-lastview:${embedToken}`);
    if (raw) setLastViewedAt(Number(raw) || 0);
  }, [embedToken]);
  // While open the customer is looking → mark everything seen (on open + as messages arrive).
  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setLastViewedAt(now);
    if (typeof window !== "undefined")
      safeLS.set(`care-widget-lastview:${embedToken}`, String(now));
  }, [open, messages.length, embedToken]);
  // Gentle collapsed-state poll (active session only, 30s, tab-paused) so a reply that lands
  // while closed is fetched and lights the dot. Without it the dot could never light.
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
  const ensureSession = useCallback(async (): Promise<StoredSession | null> => {
    if (session) return session;
    try {
      const requestId = startIdFor(startIdRef);
      const res = await fetch("/api/care/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...hostHeader() },
        body: JSON.stringify({ embedToken, requestId }),
      });
      // The id is kept until a start answers with its conversation (or it expires): a cut-off answer, a 408 or a
      // refusal after a lost answer can each follow a start that was made (cross-exam round 38, D2).
      if (!res.ok) {
        setError("Couldn't start a conversation.");
        return null;
      }
      const data = (await res.json()) as StoredSession;
      startIdRef.current = null;
      safeLS.set(storageKey, JSON.stringify(data));
      setSession(data);
      return data;
    } catch {
      setError("Couldn't reach the server.");
      return null;
    }
  }, [session, embedToken, storageKey]);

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

  const send = async () => {
    const body = draft.trim();
    // Latch synchronously BEFORE the ensureSession await — `sending` and the
    // cleared draft are set only after it, so a double-click during that
    // round-trip would post two duplicate customer messages.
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
    const tempId = `temp-${Date.now()}`;
    const pressedAt = Date.now();
    const gen = sessionGen.current;
    const stale = () => sessionGen.current !== gen;
    // No answer, a gateway page with no sentence, or an answer cut off on the way back: the words may have been saved
    // before the reply ran out of time (supervisor round 27, the same path the site chat widget has). The thread is read
    // back with this send's session; the words go back in the box only when the thread shows they were not kept.
    const copiesBefore = startsConversation || threadReadFor.current === active.conversationId ? copiesOf(messages, body) : null;
    // saved: the route said the words were saved (saidSaved), which holds even when the thread cannot be read back.
    const settleUnanswered = async (saved = false) => {
      const { kept, messages: list } = await readBackSent<Message>(active.conversationId, active.sessionToken, body, copiesBefore, pressedAt);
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
      if (list) threadReadFor.current = active.conversationId;
      if (kept || saved) {
        if (list) setMessages(list);
        setNotice(KEPT_NO_REPLY);
        return;
      }
      // Not known to be kept: the thread as read (when it could be) replaces the optimistic copy, and the words go back.
      if (list) setMessages(list);
      else setMessages((p) => p.filter((m) => m.id !== tempId));
      setDraft((d) => restoreUnsent(d, body));
      // Not known: held behind the line with Try again, which says why Send waits; not there: said once, Send free.
      if (kept === null) {
        setUnsureBody(body);
        unsureCtx.current = { conversationId: active.conversationId, sessionToken: active.sessionToken, before: copiesBefore, pressedAt, gen };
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
          const j = await res.json().catch(() => null);
          if (answerMayHaveLanded(res.status, j)) await settleUnanswered(saidSaved(j));
          else {
            setDraft((d) => restoreUnsent(d, body));
            setError(switchedUnsentLine(false));
          }
        }
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        if (answerMayHaveLanded(res.status, j)) {
          await settleUnanswered(saidSaved(j));
          return;
        }
        // The stored session points at something the server no longer accepts (401 token, 404 conversation): it is
        // dropped, so the next Send starts a fresh conversation, as loadMessages does on a 404. Before, every retry
        // sent the same dead session and failed the same way. The words go back for that one press. The dead
        // conversation's handoff, concern note and any call go with it, as Start new clears them (cross-exam round 31).
        if (res.status === 401 || res.status === 404) {
          resetConversation();
          setDraft((d) => restoreUnsent(d, body));
          setError("This conversation has ended. Press Send to start a new one with your message.");
          return;
        }
        // A refusal in the route's own words ("This conversation is closed."), never a status code.
        const said = typeof j?.error === "string" && j.error.trim() ? j.error.trim().slice(0, 200) : null;
        setError(said ?? "Couldn't send. Please try again.");
        // Restore the draft so the customer can retry without re-typing.
        setDraft((d) => restoreUnsent(d, body));
        setMessages((p) => p.filter((m) => m.id !== tempId));
        return;
      }
      // A 2xx means the words were saved, even when the answer is cut off: the message stays and the thread is read again,
      // never the words put back for a second send (the site chat widget does the same, A21).
      const data = await res.json().catch(() => null);
      if (stale()) return;
      if (!data || typeof data !== "object" || !Array.isArray(data.messages)) {
        void loadMessages();
        return;
      }
      // A partial answer carries only the new turns: they are added to the thread, which stays (as the site chat widget's
      // applySent does). A full answer is the whole thread.
      if (data.partial) {
        const incoming = data.messages as Message[];
        setMessages((prev) => {
          const have = new Set(prev.map((m) => m.id));
          return [...prev.filter((m) => m.id !== tempId), ...incoming.filter((m) => !have.has(m.id))];
        });
      } else {
        setMessages(data.messages);
      }
      if (data.handoff) {
        setHandoffNeeded(true);
        setHandoffDismissed(false);
      }
      if (typeof data.aiResponding === "boolean") setHandedOff(data.aiResponding === false);
    } catch {
      await settleUnanswered();
    } finally {
      sendingRef.current = false;
      setSending(false);
      setAiThinking(false);
    }
  };

  // Submit the handoff capture card (0188). Best-effort; keeps the card up on failure.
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
      // Audit F1 (A34 #2 / §3.4): honest note when the concern couldn't persist (pre-0188).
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
    // Voice handoff: the hook already ended the call; surface the capture card in the
    // text view the customer drops back into.
    onHandoff: () => {
      setHandoffNeeded(true);
      setHandoffDismissed(false);
    },
  });

  // Reset: end any voice call, wipe local session, clear messages.
  // The next message starts a fresh conversation server-side. The
  // previous one stays in the agent inbox for follow-up; the
  // customer just gets a clean slate to start a new topic.
  const resetConversation = useCallback(() => {
    if (voiceMode) endCall();
    if (typeof window !== "undefined") {
      safeLS.remove(storageKey);
    }
    setSession(null);
    sessionGen.current += 1;
    setMessages([]);
    setError(null);
    setNotice(null);
    // What the visitor typed and has not sent stays in the box for the fresh thread (supervisor round 30), and Send is
    // free for it: the new conversation does not hold those words (supervisor round 34: Send stayed off, unexplained).
    setUnsureBody(null);
    unsureCtx.current = null;
    setHandoffNeeded(false);
    setHandoffDismissed(false);
    setHandoffError(null);
    setConcernDeferredNote(false);
    setHandedOff(false);
  }, [voiceMode, endCall, storageKey]);

  if (!bootstrapped) {
    return (
      <div className="fixed bottom-4 right-4 w-14 h-14 rounded-full bg-surface flex items-center justify-center">
        <Loader2 className="w-4 h-4 animate-spin text-muted" aria-hidden />
      </div>
    );
  }

  if (bootstrapError) {
    return (
      <div
        role="alert"
        className="fixed bottom-4 right-4 w-72 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300"
      >
        {bootstrapError}
      </div>
    );
  }

  const posClass =
    config.position === "bottom-left" ? "bottom-4 left-4" : "bottom-4 right-4";

  return (
    <>
      {confirmDialog}
      {!open && (
        // Wrapper carries the fixed position so the unread dot can sit OUTSIDE the button's
        // overflow-hidden (which clips the logo to the circle and would otherwise clip the dot).
        <div className={`fixed ${posClass} w-14 h-14`}>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open support chat"
            style={{ backgroundColor: config.color }}
            className="w-14 h-14 rounded-full text-[#09090B] shadow-lg hover:scale-105 transition-transform flex items-center justify-center overflow-hidden"
          >
            {/* Per audit H4 (2026-06-24): the launcher bubble is the
                MOST prominent brand surface (always visible on the
                customer's site). Show the tenant logo here when set;
                fall back to the generic chat icon. SECURITY: <img src>
                only — never <object>/inline SVG (sandbox preserved). */}
            {config.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={config.logoUrl}
                alt=""
                className="w-9 h-9 rounded-full object-contain"
              />
            ) : (
              <MessageCircle className="w-6 h-6" aria-hidden />
            )}
          </button>
          {/* Read-receipt unread dot (A21 parity): a reply arrived while collapsed. */}
          {messages.some(
            (m) =>
              m.authorType !== "customer" &&
              Date.parse(m.createdAt) > lastViewedAt
          ) && (
            <span
              aria-hidden
              // pointer-events-none: this dot is a SIBLING hoisted OUT of the button (to escape the
              // button's overflow-hidden), so without it the dot paints on top of the button's
              // top-right corner and eats taps there — a dead ~12px zone on the launcher whenever an
              // unread reply exists (audit 2026-07-24). The dot is decoration; clicks must pass through.
              className="absolute top-0 right-0 w-3 h-3 bg-red-500 border-2 border-base rounded-full pointer-events-none"
            />
          )}
        </div>
      )}

      {open && (
        <div
          className={`fixed ${posClass} w-[min(380px,calc(100vw-2rem))] h-[min(560px,calc(100dvh-2rem))] bg-base border border-default rounded-2xl shadow-2xl flex flex-col overflow-hidden mb-[env(safe-area-inset-bottom)]`}
        >
          {/* Header */}
          <div
            className="px-4 py-3 border-b border-default flex items-center justify-between"
            style={{ backgroundColor: `${config.color}1A` }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {/* Per audit H4 (2026-06-24): the uploaded brand logo
                  is now actually rendered. SECURITY: render ONLY via
                  <img src> — never <object> or inline SVG — so an
                  SVG logo's scripts stay sandboxed by the browser
                  (documented constraint in the 0064 closure). */}
              {config.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={config.logoUrl}
                  alt=""
                  className="w-8 h-8 rounded-lg object-contain shrink-0 bg-base"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-primary truncate">
                  {config.greeting}
                </p>
                <p className="text-[11px] text-muted truncate">
                  {config.subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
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
                  className="text-muted hover:text-primary p-1.5 rounded-lg hover:bg-surface-raised"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  // L2.2 fix: end voice call on widget close
                  // (privacy — mic should not stay live after
                  // the customer dismisses the panel).
                  if (voiceMode) endCall();
                  setOpen(false);
                }}
                aria-label="Close"
                className="text-muted hover:text-primary p-1.5 rounded-lg hover:bg-surface-raised"
              >
                <X className="w-4 h-4" aria-hidden />
              </button>
            </div>
          </div>

          {/* Stream */}
          {/* a11y: role=log + polite live region announces incoming replies to a
              customer's screen reader (SRs announce only additions, not the initial
              history). Same fix as CareChatWidget — the two widgets share this. */}
          <div
            ref={scrollRef}
            role="log"
            aria-live="polite"
            aria-label="Support conversation"
            className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
          >
            {messages.length === 0 && (
              <div className="text-center px-4 py-8">
                {config.logoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={config.logoUrl}
                    alt=""
                    className="w-12 h-12 rounded-xl object-contain mx-auto mb-3 bg-base"
                  />
                )}
                <p className="text-sm font-medium text-primary mb-1">
                  Hi, my name is {config.aiName}.
                </p>
                <p className="text-xs text-secondary leading-relaxed max-w-[260px] mx-auto">
                  Ask anything — a real person sees these too.
                </p>
              </div>
            )}
            {messages.map((m) => (
              <Bubble key={m.id} message={m} accent={config.color} />
            ))}
            {aiThinking && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
                Thinking…
              </div>
            )}
          </div>

          {/* role=alert so a screen-reader customer HEARS why a send failed. */}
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

          {/* Standing "waiting for an agent" indicator (§1.5.2) — keeps the customer oriented
              after handoff until a human actually replies; hides once an agent message lands. */}
          {handedOff &&
            !(handoffNeeded && !handoffDismissed) &&
            !messages.some((m) => m.authorType === "agent") && (
              <div className="mx-4 my-2 flex items-center gap-2 rounded-lg border border-default bg-surface/50 px-3 py-2 text-[11px] text-secondary">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span
                    className="absolute inline-flex h-full w-full animate-ping rounded-full"
                    style={{ backgroundColor: `${config.color}99` }}
                  />
                  <span
                    className="relative inline-flex h-2 w-2 rounded-full"
                    style={{ backgroundColor: config.color }}
                  />
                </span>
                A member of our team will reply right here — you&apos;ll see it as soon as they do.
              </div>
            )}

          {/* F1 (A34/§3.4): honest note when the concern couldn't be persisted yet. */}
          {concernDeferredNote && (
            <div className="mx-4 my-2 rounded-lg border border-default bg-surface/50 px-3 py-2 text-[11px] text-secondary">
              Thanks — we&apos;ve got your details. We couldn&apos;t attach your specific
              concern just now, but a teammate will follow up on it.
            </div>
          )}

          {/* Handoff capture card (0188) — shown when Jeff hands off to a human. */}
          {handoffNeeded && !handoffDismissed && (
            <HandoffCard
              businessType={config.businessType}
              submitting={handoffSubmitting}
              error={handoffError}
              onSubmit={submitHandoff}
              onSkip={() => setHandoffDismissed(true)}
            />
          )}

          {/* Phase 9 — call mode replaces the text composer
              when voiceMode is active. */}
          {voiceMode ? (
            <VoiceSurface
              phase={voicePhase}
              accent={config.color}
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
              whatItIs="Where a visitor on a customer's own site types to the AI agent, or taps the phone to talk. Enter sends; Shift+Enter adds a line."
              why="This widget lives on someone else's website, styled in their color. The composer stays deliberately bare — no pre-chat form, no required email — because a visitor who has to fill out fields to say hello usually just leaves. Fewer fields, more conversations started."
              how="Type and press Enter. Tap the phone icon for a hands-free voice call. The thread persists on this device, and an agent reply lands here within a few seconds without a refresh."
              principle="Every field between a visitor and their first message is a place they quietly give up."
            >
            <div className="border-t border-default p-3 flex items-end gap-2 bg-surface/40">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                placeholder="Type a message…"
                aria-label="Type your message"
                className="flex-1 min-w-0 bg-base border border-default rounded-lg px-3 py-2 text-sm text-primary placeholder:text-muted focus:outline-none focus:border-strong resize-none max-h-32"
              />
              {/* "Call Jeff" — customer opt-in to phone-call
                  mode. §A18 invitation label; §A8 frames Jeff
                  as a participant, not a feature flag. */}
              <button
                type="button"
                onClick={() => void startCall()}
                aria-label={`Call ${config.aiName}`}
                title={`Call ${config.aiName} — real-time voice conversation`}
                className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-default hover:border-strong text-muted hover:text-primary"
              >
                <Phone className="w-4 h-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => void send()}
                disabled={sending || held || !draft.trim()}
                aria-label={sendAnyway ? "Send anyway" : "Send"}
                style={{ backgroundColor: config.color }}
                className={`shrink-0 h-9 flex items-center justify-center rounded-lg text-[#09090B] disabled:opacity-40 ${sendAnyway ? "px-3 text-xs font-semibold" : "w-9"}`}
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
          )}

          {config.displayName && (
            <div className="text-center text-[10px] text-muted py-1 border-t border-default">
              Powered by C.A.R.E
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Bubble({
  message,
  accent,
}: {
  message: Message;
  accent: string;
}) {
  const isCustomer = message.authorType === "customer";
  if (message.authorType === "system") {
    return (
      <div className="text-center text-[10px] text-muted italic py-1">
        {message.body}
      </div>
    );
  }
  return (
    <div className={`flex ${isCustomer ? "justify-end" : "justify-start"}`}>
      <div
        style={
          isCustomer ? { backgroundColor: accent, color: "#09090B" } : undefined
        }
        className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words ${
          isCustomer ? "rounded-br-sm" : "bg-surface text-primary border border-default rounded-bl-sm"
        }`}
      >
        {message.body}
      </div>
    </div>
  );
}
