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

/** Whether a start answer may have made the conversation without the widget learning it: keep the id for the retry. */
export function startMayHaveLanded(status: number | null): boolean {
  return status === null || status >= 500;
}
