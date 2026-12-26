/**
 * "Read the prospect" on the coach screen, held while it may still be running (sweep 2026-12-26).
 *
 * It calls /api/coach/extension/dissect, which saves nothing. A press whose answer never came (no answer at all, a 2xx
 * cut off, a 5xx or 408 with no sentence of its own) may still be running on the server, and the route's 409 busy answer
 * says one is; pressing again paid for the whole read twice. So the read is held, in this module, until the route's
 * maxDuration plus the web's margin has passed since the press (busy-run's busyHoldUntil). The hold lives here rather
 * than in the screen, so leaving the screen and coming back inside the window keeps it. Nothing the rep typed is touched.
 *
 * Kept apart from `coach-api` (which imports a native module) so it can be tested.
 */
import { busyHoldUntil, busyRunMessage, stoppedHoldUntil } from './busy-run';

/** The route's maxDuration (src/app/api/coach/extension/dissect/route.ts). */
export const EXTENSION_DISSECT_MAX_S = 60;

/** Said once the hold has run out with nothing back. */
export const DISSECT_FREED_LINE = 'The prospect read did not come back. You can ask for it again.';

export type DissectHold = { line: string; until: number };

const holds = new Map<string, DissectHold>();

/** The hold still standing for this person's coach slot, or null. One whose time has passed is cleared. */
export function dissectHeld(key: string, now: number = Date.now()): DissectHold | null {
  const hold = holds.get(key);
  if (!hold) return null;
  if (now < hold.until) return hold;
  holds.delete(key);
  return null;
}

/**
 * Whether the server wrote a sentence: not empty, not the client's own "HTTP 504", not a framework page (HTML, or a
 * platform notice that does not end like a sentence). The coach-api client puts a non-JSON body into the message.
 */
function isSentence(message: unknown): boolean {
  const said = typeof message === 'string' ? message.trim() : '';
  if (!said || /^HTTP \d+$/.test(said) || said.includes('<')) return false;
  return /[.!?]["')]?$/.test(said);
}

/** A failed press that may still be running: no answer came at all, or a 5xx or 408 with no sentence of its own. */
export function dissectAnswerLost(e: unknown): boolean {
  const err = e as { status?: unknown; message?: unknown } | null;
  const status = typeof err?.status === 'number' && Number.isFinite(err.status) ? err.status : null;
  if (status === null) return true;
  if (status !== 408 && status < 500) return false;
  return !isSentence(err?.message);
}

function hold(key: string, line: string, pressedAt: number, until: number = busyHoldUntil(pressedAt, EXTENSION_DISSECT_MAX_S)): DissectHold {
  const h = { line, until };
  holds.set(key, h);
  return h;
}

const LOST_LINE = 'The prospect read did not answer, so it may still be working. It is not asked for again until that run has had time to finish, so nothing is paid for twice.';

export const STOPPED_LINE = 'The prospect read stopped before it finished, so it is not asked for again until the server has let go of that run, and nothing is paid for twice.';

/** A 2xx whose body could not be read (cut off on the way): held as lost. */
export function holdDissectLost(key: string, pressedAt: number): DissectHold {
  return hold(key, LOST_LINE, pressedAt);
}

/**
 * After a failed press pressed at `pressedAt`: the hold when the route said a read is already going or the answer was
 * lost, else null (an ordinary refusal, shown as it is).
 */
export function dissectHoldAfterFailure(key: string, e: unknown, pressedAt: number): DissectHold | null {
  const busy = busyRunMessage(e);
  if (busy) return hold(key, `${busy} The prospect read is not asked for again until that run has had time to finish, so nothing is paid for twice.`, pressedAt);
  if (!dissectAnswerLost(e)) return null;
  // A 504 or 408 is the platform stopping the read before it let go of its claim, which the server keeps until it goes
  // stale; held only to the plain window, the next press would just be told it is busy (review round 47).
  const status = (e as { status?: unknown } | null)?.status;
  if (status === 504 || status === 408) return hold(key, STOPPED_LINE, pressedAt, stoppedHoldUntil(pressedAt, EXTENSION_DISSECT_MAX_S));
  return hold(key, LOST_LINE, pressedAt);
}
