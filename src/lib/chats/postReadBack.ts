/**
 * After a team chat post failed, did it land? The browser inserts the row itself, so a connection that drops after the
 * insert reached the database reads as a failure for a message that is in the thread (supervisor round 29). The thread
 * is read back, and only copies of these exact words by this author beyond the count before the send count as landed,
 * the same question the C.A.R.E widgets ask (sendReadBack.ts, A21).
 *
 * landed: true when a new copy is there, false when the thread was read and it is not, null when the read failed.
 */
export type Authored = { authorId: string | null; body: string | null };

export function authoredCopies(list: readonly Authored[], authorId: string | null, body: string): number {
  return list.filter((m) => m.authorId === authorId && m.body === body).length;
}

export async function readBackPost<M extends Authored>(
  read: () => Promise<M[]>,
  authorId: string | null,
  body: string,
  copiesBefore: number,
): Promise<{ landed: boolean | null; messages: M[] | null }> {
  let messages: M[];
  try {
    messages = await read();
  } catch {
    return { landed: null, messages: null };
  }
  // Without a known author nothing can be matched as mine: not known, never a guess either way.
  if (!authorId) return { landed: null, messages };
  return { landed: authoredCopies(messages, authorId, body) > copiesBefore, messages };
}
