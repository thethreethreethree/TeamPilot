/**
 * Listen later (Gong F30.7 "listen to calls … listen-later" on the phone; on the website F12.6 / F9.16).
 *
 * The website's one-tap "Listen later" puts a call in the caller's own library folder of that name
 * (/api/coach/remote/library, scope "mine", found by name and made on first use). The phone uses the same folder through
 * the same route, so a call saved on either shows on both. Nothing here decides who may hear what: the route only lists
 * items the caller may play, and the call screen opens a call under the call's own access rules.
 *
 * The library keeps every add as its own item (no uniqueness rule), so the phone never adds a call it already holds
 * there: it asks the folder first and shows "In Listen later" instead. The list shows each call once.
 */
export const LISTEN_LATER_FOLDER = 'Listen later';
export const LIBRARY_PATH = '/api/coach/remote/library';
export const LIBRARY_MINE_PATH = `${LIBRARY_PATH}?scope=mine`;

export type LibraryItem = {
  id: string;
  folderName: string;
  sessionId: string;
  callLabel: string | null;
  callStartedAt: string | null;
  repName: string | null;
  note: string | null;
  clip: { startMs: number; endMs: number; title: string | null } | null;
  canOpenCall: boolean;
  canRemove: boolean;
  addedAt: string;
};

export type LibraryReply =
  | { available: true; items: LibraryItem[]; truncated?: boolean }
  | { available: false; reason?: string };

/** The add request for a whole call. */
export function addBody(sessionId: string) {
  return { action: 'add' as const, scope: 'mine' as const, sessionId, folderName: LISTEN_LATER_FOLDER };
}

/** The remove request for one saved item. */
export function removeBody(itemId: string) {
  return { action: 'remove' as const, itemId };
}

/** Whether a reply is one the route promises; anything else is a failure, never an empty list. */
export function isLibraryReply(d: unknown): d is LibraryReply {
  if (!d || typeof d !== 'object') return false;
  const r = d as { available?: unknown; items?: unknown };
  if (r.available === false) return true;
  return r.available === true && Array.isArray(r.items);
}

/** The Listen later folder's calls, each once (its newest add), newest first. A sub-folder ("Listen later/x") is not it. */
export function listenLaterItems(items: LibraryItem[]): LibraryItem[] {
  const bySession = new Map<string, LibraryItem>();
  for (const i of items) {
    if (i.folderName !== LISTEN_LATER_FOLDER) continue;
    const cur = bySession.get(i.sessionId);
    if (!cur || i.addedAt > cur.addedAt) bySession.set(i.sessionId, i);
  }
  return [...bySession.values()].sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0));
}

/** The calls already in Listen later, so the phone never adds one twice. */
export function savedSessions(items: LibraryItem[]): Set<string> {
  return new Set(listenLaterItems(items).map((i) => i.sessionId));
}

/** Every saved item for a call: removing a call from the list removes each copy, so it doesn't reappear. */
export function itemsForSession(items: LibraryItem[], sessionId: string): LibraryItem[] {
  return items.filter((i) => i.folderName === LISTEN_LATER_FOLDER && i.sessionId === sessionId);
}
