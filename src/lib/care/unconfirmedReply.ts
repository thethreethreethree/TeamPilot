/**
 * Replies that may have reached the customer without the agent knowing (cross-exam round 19, 2026-12-24).
 *
 * A send that got no answer, or an answer that could not say whether the reply was saved, may still have posted it.
 * Until the thread shows it, sending the same words to the same conversation asks first. Each conversation keeps its
 * own records, one per set of words: before, one slot for the whole tab was cleared by any later send, so a reply sent to customer B made the
 * same words go to customer A a second time without a question. Kept in this tab's sessionStorage so a remounted screen
 * still asks; sign-out and a different person signing in clear the whole of it (prepareSignOut, BrowserOwner).
 *
 * checked says what the agent is told: true when the thread was read afterwards and did not show the reply, false when
 * it could not be read (or there was nothing to compare against), so nobody is told "it did not show" when nobody
 * looked. note says it was an internal note: a note never reaches the customer, so the same words sent as a reply are
 * not asked about, and a note sent again is asked about as a note (cross-exam round 20).
 *
 * A tab whose storage refuses writes (private mode, full) keeps the records in memory instead (cross-exam round 20):
 * before, the question was skipped there, which is exactly the path where a reply reached the customer twice.
 */
const KEY = "care:unconfirmed-replies.v2";
const KEEP_MAX = 20;
const PER_CONVERSATION_MAX = 5;

export type UnconfirmedReply = { text: string; checked: boolean; note: boolean };

// Used only once storage has refused a write; cleared with everything else at sign-out (clearPersonalBrowserData).
let memory: Record<string, UnconfirmedReply[]> | null = null;

function entriesOf(v: unknown): UnconfirmedReply[] {
  if (!Array.isArray(v)) return [];
  const out: UnconfirmedReply[] = [];
  for (const e of v) {
    const r = e as Partial<UnconfirmedReply> | null;
    if (r && typeof r.text === "string" && r.text.trim()) out.push({ text: r.text.trim(), checked: r.checked === true, note: r.note === true });
  }
  return out.slice(-PER_CONVERSATION_MAX);
}

function readAll(): Record<string, UnconfirmedReply[]> {
  if (memory) return structuredClone(memory);
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, UnconfirmedReply[]> = {};
    for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
      const list = entriesOf(e);
      if (list.length) out[id] = list;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, UnconfirmedReply[]>): void {
  try {
    for (const id of Object.keys(all)) if (!all[id]?.length) delete all[id];
    const ids = Object.keys(all);
    for (const id of ids.slice(0, Math.max(0, ids.length - KEEP_MAX))) delete all[id];
    if (Object.keys(all).length) window.sessionStorage.setItem(KEY, JSON.stringify(all));
    else window.sessionStorage.removeItem(KEY);
    memory = null;
  } catch {
    // Storage refused (private mode, full): kept in memory for as long as this page lives.
    memory = structuredClone(all);
  }
}

/** These words, in this conversation, may already have been sent: the record, or null. */
export function readUnconfirmedReply(conversationId: string, text: string, note = false): UnconfirmedReply | null {
  const t = text.trim();
  return readAll()[conversationId]?.find((e) => e.text === t && e.note === note) ?? null;
}

/** Records (or updates) these words in this conversation as possibly sent. Other words kept there stay kept. */
export function markUnconfirmedReply(conversationId: string, text: string, checked: boolean, note = false): void {
  const t = text.trim();
  if (!t) return;
  const all = readAll();
  const list = (all[conversationId] ?? []).filter((e) => !(e.text === t && e.note === note));
  delete all[conversationId];
  all[conversationId] = [...list, { text: t, checked, note }].slice(-PER_CONVERSATION_MAX);
  writeAll(all);
}

/** Forgets these words in this conversation only: a send of other words, or in another conversation, clears nothing. */
export function clearUnconfirmedReply(conversationId: string, text: string, note = false): void {
  const t = text.trim();
  const all = readAll();
  if (!all[conversationId]?.some((e) => e.text === t && e.note === note)) return;
  all[conversationId] = (all[conversationId] ?? []).filter((e) => !(e.text === t && e.note === note));
  writeAll(all);
}

/** Sign-out: the records kept in memory go with the session (storage ones go with sessionStorage.clear()). */
export function forgetUnconfirmedReplies(): void {
  memory = null;
}
