/**
 * The C.A.R.E reply being typed, kept in this tab while it is unsent (supervisor review round 9, 2026-12-24).
 *
 * A session ended on another device now sends this tab to sign-in within one inbox poll, and the reply lived only in
 * React state, so a half-typed answer to a customer was lost. It is kept here, for one conversation at a time, and put
 * back only in that conversation: never in another one, where Send would post it to the wrong customer.
 *
 * sessionStorage belongs to this tab alone and ends with it. Signing out clears it (clearPersonalBrowserData), and so
 * does a different person signing in on this browser (BrowserOwner), so a kept reply only ever returns to the person
 * who wrote it. Whether it was an internal note is kept with it: a note put back as a customer reply would be sent to
 * the customer, so anything but a plain false reads as a note.
 *
 * A Co-Pilot draft keeps where it came from (supervisor round 10, 2026-12-24): the draft the Co-Pilot wrote and its
 * reasoning. Without them a reply that came back was sent as the agent's own writing, so the learning record and the
 * Coach's grading lost the Co-Pilot's part. A malformed record reads as no Co-Pilot draft.
 *
 * One reply per conversation (cross-exam round 17, 2026-12-24). A single kept reply for the whole tab meant a keystroke
 * anywhere silently replaced a refused reply the agent had just been told was kept, and rounds 13 to 17 each patched one
 * more edge of that one slot. Each conversation now keeps its own, so a reply typed in B never touches A's. The most
 * recent KEEP_MAX are kept; a reply kept under the old single-slot key is still read for its own conversation, so
 * nothing kept before this change is lost.
 */
const KEY = "care:reply-drafts.v2";
/** The single-slot key used before 2026-12-24: read for its own conversation, and removed once that one is rewritten. */
const LEGACY_KEY = "care:reply-draft.v1";
const KEEP_MAX = 20;

export type KeptAiDraft = { original: string; reasoning: string | null };
export type KeptReplyDraft = { conversationId: string; text: string; note: boolean; ai: KeptAiDraft | null };
type Entry = { text: string; note: boolean; ai: KeptAiDraft | null };

function aiOf(v: unknown): KeptAiDraft | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Partial<KeptAiDraft>;
  if (typeof a.original !== "string" || !a.original) return null;
  return { original: a.original, reasoning: typeof a.reasoning === "string" ? a.reasoning : null };
}

/** A stored entry, or null when it is missing, damaged or blank. A note flag that is not exactly false reads as a note. */
function entryOf(v: unknown): Entry | null {
  if (!v || typeof v !== "object") return null;
  const e = v as { text?: unknown; note?: unknown; ai?: unknown };
  if (typeof e.text !== "string" || !e.text.trim()) return null;
  return { text: e.text, note: e.note !== false, ai: aiOf(e.ai) };
}

function readAll(): Record<string, Entry> {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, Entry> = {};
    for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
      const entry = entryOf(e);
      if (entry) out[id] = entry;
    }
    return out;
  } catch {
    return {};
  }
}

function readLegacy(conversationId: string): Entry | null {
  try {
    const raw = window.sessionStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { conversationId?: unknown } | null;
    if (!v || v.conversationId !== conversationId) return null;
    return entryOf(v);
  } catch {
    return null;
  }
}

/** The unsent reply kept for this conversation, or null. Another conversation's is never returned. */
export function readKeptReplyDraft(conversationId: string): KeptReplyDraft | null {
  const entry = readAll()[conversationId] ?? readLegacy(conversationId);
  return entry ? { conversationId, ...entry } : null;
}

/** Keep this conversation's unsent reply, or forget it once it is sent or emptied. Other conversations' are left alone. */
export function keepReplyDraft(conversationId: string, text: string, note: boolean, ai: KeptAiDraft | null = null): void {
  try {
    const all = readAll();
    delete all[conversationId];
    if (text.trim()) all[conversationId] = { text, note, ai };
    const ids = Object.keys(all);
    for (const id of ids.slice(0, Math.max(0, ids.length - KEEP_MAX))) delete all[id];
    if (Object.keys(all).length) window.sessionStorage.setItem(KEY, JSON.stringify(all));
    else window.sessionStorage.removeItem(KEY);
    if (readLegacy(conversationId)) window.sessionStorage.removeItem(LEGACY_KEY);
  } catch {
    /* storage disabled or full: the reply simply is not kept */
  }
}
