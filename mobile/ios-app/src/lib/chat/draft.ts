/**
 * What to do with a chat message that did not send.
 *
 * THE PROMISE THAT WAS NOT KEPT. The topic screen told a rep, on a failed send,
 * that their message "will send itself when you have one". It could not: the
 * message and the typed text both lived in component state, so backing out of
 * the thread — or the OS reclaiming the screen — threw both away silently.
 *
 * A rep types a reply at a door with no signal, reads that sentence, taps back
 * to the topic list, and their words are gone. Worse than losing them would have
 * been fine; the app had said they were safe.
 *
 * THE FIVE-MINUTE WINDOW IS KEPT, and it is not a timeout on the words — only on
 * sending them AUTOMATICALLY. A reply landing an hour late in a conversation
 * that has moved on reads as though the rep was not paying attention. After the
 * window the text is put back in the box, where they can see it and decide. The
 * distinction matters: the message is never discarded, only ever un-automated.
 */

export const RETRY_WINDOW_MS = 5 * 60 * 1000;

export type HeldDraft = {
  /** The words. Never dropped by anything in this module. */
  body: string;
  /** When the send was first attempted. */
  at: number;
  /**
   * The message this draft answers, if any.
   *
   * OPTIONAL ON PURPOSE: drafts held before replying existed have no such field,
   * and a rep's unsent words must survive the upgrade. Absent means top-level,
   * which is what those drafts always were.
   *
   * It has to persist WITH the words. A reply restored without its target would
   * post as a flat message — landing under a question as a verdict on the whole
   * topic, which is the exact confusion the reply marker exists to prevent.
   */
  replyToId?: string | null;
};

export type DraftAction =
  /** Online, inside the window: send it now, without the rep doing anything. */
  | { kind: 'send'; body: string; replyToId: string | null }
  /** The words go back in the box; the rep decides. Carries why, to say it. */
  | { kind: 'restore'; body: string; because: 'stale' | 'offline'; replyToId: string | null }
  /** Nothing held. */
  | { kind: 'none' };

export function draftAction(
  held: HeldDraft | null,
  opts: { online: boolean; now: number; spent?: boolean },
): DraftAction {
  if (!held || !held.body.trim()) return { kind: 'none' };
  if (opts.now - held.at > RETRY_WINDOW_MS) {
    // Stale beats offline: once the thread has moved on it does not matter
    // whether there is signal now, this is no longer something to send silently.
    return { kind: 'restore', body: held.body, because: 'stale', replyToId: held.replyToId ?? null };
  }
  if (!opts.online) {
    return { kind: 'restore', body: held.body, because: 'offline', replyToId: held.replyToId ?? null };
  }
  // One automatic try each time the connection comes back (sweep 2026-12-26): a send that failed while online
  // flipped `sending` back, which re-ran the screen's effect and sent again, back to back, for as long as the
  // server kept refusing. After a try, the words wait for the rep or for the next time the phone comes online.
  if (opts.spent) return { kind: 'none' };
  return { kind: 'send', body: held.body, replyToId: held.replyToId ?? null };
}

/**
 * How long before the press a copy may be dated and still be this message: the server stamps it with its own clock,
 * and the phone's need not agree.
 */
export const LANDED_SKEW_MS = 2 * 60 * 1000;

export type SentRow = { id: string; authorId: string | null; body: string | null; replyToId: string | null; createdAt: string };

/**
 * The copy of a held message that already reached the thread, or null (sweep 2026-12-26).
 *
 * A send whose answer was lost may still have been saved, and the held words were sent again on their own when the
 * signal came back: the same message twice in the thread. So any resend first reads the thread and looks for it: the
 * rep's own message, the same words, under the same reply target, dated from just before the press on, and not one
 * that was already on screen when they pressed (`seen`; absent after a restart, when only the date can tell).
 */
export function landedCopy<T extends SentRow>(
  rows: readonly T[],
  held: HeldDraft,
  userId: string,
  seen?: ReadonlySet<string> | null,
): T | null {
  const body = held.body.trim();
  if (!body) return null;
  const since = held.at - LANDED_SKEW_MS;
  const target = held.replyToId ?? null;
  return (
    rows.find(
      (m) =>
        m.authorId === userId &&
        (m.body ?? '').trim() === body &&
        (m.replyToId ?? null) === target &&
        !seen?.has(m.id) &&
        Date.parse(m.createdAt) >= since,
    ) ?? null
  );
}

/** Said when the thread showed the message had already gone. */
export const ALREADY_SENT_LINE = 'That message had already sent, so it was not sent again.';

/** Said when the thread could not be read to check. Nothing is sent blind. */
export const UNCHECKED_LINE =
  'That message may already have sent, and the conversation could not be read to check, so it was not sent again. It is still here; press Send to check again.';

/** What the screen says about a restored message. Never blames the rep. */
export function restoreMessage(because: 'stale' | 'offline'): string {
  if (because === 'stale') {
    return 'This was waiting a while and the thread has probably moved on, so it was not sent on its own. It is still here — send it when you are ready.';
  }
  return 'No signal yet. Your message is still here and goes out as soon as you have one.';
}
