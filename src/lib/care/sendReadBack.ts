import { madeSincePress } from "@/lib/http/madeSincePress";

/**
 * After a customer's message got no answer (or a gateway page with no sentence), was it kept?
 *
 * The message route saves the customer's words before the reply runs, so a reply that outlasts the gateway leaves the
 * words saved behind a 504. Putting them back in the box then invites a second send (supervisor round 27). Both the
 * site chat widget and the embedded widget on client sites ask this one question the same way (A21: one feature, one
 * behaviour), with the session the send used.
 *
 * kept: true when the thread now holds more copies of these exact words than it did before the send (words said earlier
 * in the thread do not count), false when the thread was read and they are not there, null when it could not be read.
 *
 * copiesBefore is null when the widget never read this thread before the send (its opening read failed), so the earlier
 * copies are unknown: a copy found then may be an old one, and kept is null, never true (cross-exam round 28: a repeated
 * "yes" that was not saved read as kept and the box emptied). No copy at all is still false. With pressedAt (the moment of
 * Send), a copy made since the press counts as this one and copies all made before it do not (sweep 2026-12-25), so a
 * Try again after a lost answer can settle the hold instead of staying unknown for good.
 */
export interface SentReadBack<M> {
  kept: boolean | null;
  messages: M[] | null;
}

type Said = { authorType?: unknown; body?: unknown; createdAt?: unknown };

export function copiesOf(messages: readonly Said[], body: string): number {
  return messages.filter((m) => m.authorType === "customer" && m.body === body).length;
}

export async function readBackSent<M extends Said>(
  conversationId: string,
  sessionToken: string,
  body: string,
  copiesBefore: number | null,
  pressedAt?: number,
): Promise<SentReadBack<M>> {
  try {
    const r = await fetch(`/api/care/conversations/${conversationId}/messages`, {
      headers: { "x-care-session": sessionToken },
    });
    const d = r.ok ? ((await r.json().catch(() => null)) as { messages?: unknown } | null) : null;
    if (!d || !Array.isArray(d.messages)) return { kept: null, messages: null };
    const list = d.messages as M[];
    const now = copiesOf(list, body);
    if (copiesBefore === null) {
      if (now === 0) return { kept: false, messages: list };
      if (pressedAt === undefined) return { kept: null, messages: list };
      const since = list
        .filter((m) => m.authorType === "customer" && m.body === body)
        .map((m) => madeSincePress(typeof m.createdAt === "string" ? m.createdAt : null, pressedAt));
      if (since.some((s) => s === true)) return { kept: true, messages: list };
      return { kept: since.every((s) => s === false) ? false : null, messages: list };
    }
    return { kept: now > copiesBefore, messages: list };
  } catch {
    return { kept: null, messages: null };
  }
}

/** What the visitor reads when the words go back in the box. Not known to be kept, Send waits behind Try again, which
 *  reads the conversation (sweep 2026-12-25: the only way out was to change the words). */
export function unsentLine(kept: boolean | null): string {
  return kept === false ? "Couldn't send. Please try again." : heldNote("whole", "message", "the conversation");
}

/**
 * What a Try again read says when it shows the words were not sent, so Send is free for the same words (sweep
 * 2026-12-25). `where` is what was read, as a sentence starts ("The conversation").
 */
export function notSentLine(what = "message", where = "The conversation"): string {
  return `${where} read again does not show your ${what}, so it was not sent. Press Send to send it.`;
}

/** The box after a Try again read shows held words were posted: they leave, and words typed after them stay. */
export function dropHeld(draft: string, held: string): string {
  const d = draft.trim();
  if (d === held) return "";
  return d.startsWith(`${held}\n`) ? d.slice(held.length).trimStart() : draft;
}

/**
 * What the visitor reads when a send settles after they started a new conversation and the words were not known to be
 * kept: they come back in the box for the new conversation, never dropped (supervisor round 31). The visitor cannot see
 * the old conversation, so the line never asks them to check it; Send reads "Send anyway" while those words are
 * still in the box (cross-exam round 35).
 */
export function switchedUnsentLine(kept: boolean | null): string {
  return kept === false
    ? "Your last message wasn't sent before you started a new conversation. It is back in the box."
    : "Your last message may already be with our team, in the conversation before this one. It is back in the box: press Send anyway to send it in this conversation too.";
}

/**
 * The box after a send that did not go through: the unsent words come back above anything typed since Send, never in
 * place of it (supervisor round 29: a second message typed while the first was on its way was wiped).
 */
export function restoreUnsent(current: string, body: string): string {
  return current.trim() ? `${body}\n\n${current}` : body;
}

/**
 * Whether words that may already be posted are still in the box, so Send waits: "whole" when the box holds only them,
 * "start" when restoreUnsent put them back above words typed since (supervisor round 32: comparing the whole box let
 * one press post them again as soon as anything else was typed). Any change to the held words themselves frees it.
 */
export function heldIn(draft: string, held: string | null): "whole" | "start" | null {
  if (held === null || !held) return null;
  const d = draft.trim();
  if (d === held) return "whole";
  return d.startsWith(`${held}\n`) ? "start" : null;
}

/** The line under a box whose words may already be posted, for either shape heldIn reports. It is only shown while the
 *  read that would tell failed, so it says so, with Try again beside it (sweep 2026-12-25). */
export function heldNote(shape: "whole" | "start", what = "message", where = "the thread above"): string {
  return shape === "whole"
    ? `The server did not answer, so this ${what} may have posted, and ${where} could not be read to check. Send waits until Try again reads it, so it is not sent twice.`
    : `The first part may have posted already, and ${where} could not be read to check. Send waits until Try again reads it; what you typed after it stays.`;
}

/**
 * What the visitor reads when the read-back finds their words kept but no reply came (the route hands the thread to the
 * team then). Said as a status, not an error: nothing is to be sent again (supervisor round 29: silence left them
 * waiting on nobody).
 */
export const KEPT_NO_REPLY = "Your message is in, but the reply didn't come through. Our team can see it in the conversation.";

/**
 * Whether the route said the words were saved (it answers 500 saved:true when it fails after the save). That is the
 * server's own word, so it counts as kept even when the read-back cannot load the thread (cross-exam round 29: a
 * failing database failed the read-back too, and the words went back in the box to be sent twice).
 */
export function saidSaved(body: unknown): boolean {
  return !!body && typeof body === "object" && (body as { saved?: unknown }).saved === true;
}
