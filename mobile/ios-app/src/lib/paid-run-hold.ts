/**
 * A paid run that saves nothing, on the phone (sweep 2026-12-26): a skill's guide in Training and a practice rebuilt from
 * a recorded pitch. A press whose answer never came may still be running on the server, and the route's 409 busy
 * answer says one is; pressing again (reopening the guide, coming back to the practice) paid for the whole run again.
 * So the run is held, in this module, until the route's maxDuration plus the web's margin has passed since the press
 * (busyHoldUntil): the screen says why, and asks for nothing until then.
 *
 * Kept apart from `coach-api` (which imports a native module) so it can be tested.
 */
import { busyHoldUntil, busyRunMessage, stoppedHoldUntil } from './busy-run';

/** The coaching-material route's maxDuration (src/app/api/coach/sales-session/coaching-material/route.ts). */
export const COACHING_MATERIAL_MAX_S = 60;
/** The from-pitch route's maxDuration (src/app/api/coach/sales-session/practice-scenario/from-pitch/route.ts). */
export const FROM_PITCH_MAX_S = 60;

export type PhoneRunHold = { line: string; until: number };

const holds = new Map<string, PhoneRunHold>();

/** The hold still standing for this run, or null. One whose time has passed is cleared. */
export function runHeld(key: string, now: number = Date.now()): PhoneRunHold | null {
  const hold = holds.get(key);
  if (!hold) return null;
  if (now < hold.until) return hold;
  holds.delete(key);
  return null;
}

/**
 * Whether a failed press may still be running: no answer came at all, or a gateway answered 5xx with no sentence of its
 * own. A 504 or 408 says the platform stopped it (held on its own, answerTimedOut), and an answer with a sentence is the
 * route's refusal.
 */
export function answerLost(e: unknown): boolean {
  const err = e as { status?: unknown; message?: unknown } | null;
  const status = typeof err?.status === 'number' ? err.status : null;
  if (status === null) return true;
  if (status === 504 || status === 408 || status < 500) return false;
  const said = typeof err?.message === 'string' ? err.message.trim() : '';
  return !said || /^HTTP \d+$/.test(said);
}

/** A 504 or 408: the platform stopped the run before it let go of its claim (review round 47). */
export function answerTimedOut(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return status === 504 || status === 408;
}

/**
 * After a failed press of the run `key` (pressed at `pressedAt`, on a route whose maxDuration is `maxDurationS`): the
 * hold, when the route said a run is already going or the answer was lost, else null (an ordinary failure). `what`
 * names the run in the held line.
 */
export function holdAfterFailure(key: string, e: unknown, pressedAt: number, maxDurationS: number, what: string): PhoneRunHold | null {
  const busy = busyRunMessage(e);
  if (!busy && answerTimedOut(e)) {
    // The server keeps the stopped run's claim until it goes stale; a press before then would only be told it is busy.
    const stopped = { line: `${what} stopped before it finished, so it is not asked for again until the server has let go of that run, and nothing is paid for twice.`, until: stoppedHoldUntil(pressedAt, maxDurationS) };
    holds.set(key, stopped);
    return stopped;
  }
  if (!busy && !answerLost(e)) return null;
  const line = busy
    ? `${busy} ${what} is not asked for again until that run has had time to finish, so nothing is paid for twice.`
    : `${what} did not come back and may still be being written, so it is not asked for again until that run has had time to finish, and nothing is paid for twice.`;
  const hold = { line, until: busyHoldUntil(pressedAt, maxDurationS) };
  holds.set(key, hold);
  return hold;
}
