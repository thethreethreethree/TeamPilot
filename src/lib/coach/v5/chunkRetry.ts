/**
 * Sending a live call's audio chunk until it lands (supervisor round 65). The recorder used to try a chunk twice, 1.5 s
 * apart; a blip longer than that left a hole for good, and a manager listening live could never get past it (the
 * stored run of chunks stops at the first missing one). A chunk is now tried again with growing waits, about ten
 * minutes in all, while the answer could change: no answer, a server error, 401, 408 or 429. A refusal that won't change
 * (a bad chunk, signed out, not the rep's call, the call's length cap) is not retried. The route keeps one copy per
 * chunk, so a retry of a chunk that did land changes nothing. Pure apart from the timers.
 */
export const CHUNK_RETRY_MS: readonly number[] = [1_500, 5_000, 15_000, 30_000, 60_000, 60_000, 60_000, 120_000, 120_000, 120_000];

/** Whether an answer (null: none came back) is worth trying the chunk again for. */
// 401 too (cross-exam round 66): the route answers 401 when its sign-in check fails for a moment, and a refreshed session
// lets the chunk land; the old code tried it a second time.
export const chunkRetryWorth = (status: number | null) => status === null || status >= 500 || status === 401 || status === 408 || status === 429;

/** Sends once, and again after each wait while the answer is worth retrying. Resolves true once it lands. */
export function sendUntilStored(
  send: () => Promise<Response>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  const go = async (n: number): Promise<boolean> => {
    let status: number | null = null;
    try {
      const r = await send();
      if (r.ok) return true;
      status = r.status;
    } catch {
      status = null;
    }
    const next = CHUNK_RETRY_MS[n];
    if (!chunkRetryWorth(status) || next === undefined) return false;
    await wait(next);
    return go(n + 1);
  };
  return go(0);
}

/**
 * sendUntilStored, and `onRemoved` is called when the route answers 410: the call's recording was deleted or erased
 * (0610/0612), so no later chunk will be stored either. A 410 is not retried (chunkRetryWorth). Supervisor round 67.
 */
export function sendUntilStoredTellingRemoved(
  send: () => Promise<Response>,
  onRemoved: () => void,
  wait?: (ms: number) => Promise<void>,
): Promise<boolean> {
  return sendUntilStored(async () => {
    const r = await send();
    if (r.status === 410) onRemoved();
    return r;
  }, wait);
}
