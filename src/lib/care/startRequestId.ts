/**
 * A widget's id for one attempt to start a conversation (0592). It goes with the start request and again with a retry
 * after a lost answer, so the route answers with the conversation the first attempt made rather than leaving it empty
 * and making another. Letters, digits and dashes, as the route accepts.
 */
export function newStartRequestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
}


/** How long a widget keeps a start id: under the server's ten-minute window, so a kept id is never one it has forgotten. */
export const START_ID_KEEP_MS = 9 * 60_000;

export type KeptStartId = { id: string; at: number };

/**
 * The id to send with a start: the kept one while it is young enough to find what it made, else a new one
 * (supervisor round 38). Writes the choice back into the ref.
 */
export function startIdFor(ref: { current: KeptStartId | null }, now: number = Date.now()): string {
  const kept = ref.current;
  if (kept && now - kept.at < START_ID_KEEP_MS) return kept.id;
  ref.current = { id: newStartRequestId(), at: now };
  return ref.current.id;
}
