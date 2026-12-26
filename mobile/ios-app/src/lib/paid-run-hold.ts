/**
 * A paid run that saves nothing, on the phone (sweep 2026-12-26): a skill's guide in Training and a practice rebuilt from
 * a recorded pitch. A press whose answer never came may still be running on the server, and the route's 409 busy
 * answer says one is; pressing again (reopening the guide, coming back to the practice) paid for the whole run again.
 * So the run is held, in this module, until the route's maxDuration plus the web's margin has passed since the press
 * (busyHoldUntil): the screen says why, and asks for nothing until then.
 *
 * Kept apart from `coach-api` (which imports a native module) so it can be tested.
 */
import { busyHoldUntil, busyRunMessage, isServerSentence, stoppedHoldUntil } from './busy-run';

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
 * own (an empty body, "HTTP 502", or a gateway's text or HTML page, review round 48). A 504 or 408 says the platform stopped it (held on its own, answerTimedOut), and an answer with a sentence is the
 * route's refusal.
 */
export function answerLost(e: unknown): boolean {
  const err = e as { status?: unknown; message?: unknown } | null;
  const status = typeof err?.status === 'number' ? err.status : null;
  if (status === null) return true;
  if (status === 504 || status === 408 || status < 500) return false;
  // A gateway's plain-text or HTML page lands in the message too: only a real sentence is the route's refusal.
  return !isServerSentence(err?.message);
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
export function holdAfterFailure(key: string, e: unknown, pressedAt: number, maxDurationS: number, what: string, online: boolean | null = null): PhoneRunHold | null {
  if (neverSent(e, online)) return null;
  const busy = busyRunMessage(e);
  if (!busy && answerTimedOut(e)) {
    // The server keeps the stopped run's claim until it goes stale; a press before then would only be told it is busy.
    const stopped = { line: stoppedLine(what), until: stoppedHoldUntil(pressedAt, maxDurationS) };
    holds.set(key, stopped);
    return stopped;
  }
  if (!busy && !answerLost(e)) return null;
  const line = busy
    ? `${busy} ${what} is not asked for again until that run has had time to finish, so nothing is paid for twice.`
    : lostLine(what);
  const hold = { line, until: busyHoldUntil(pressedAt, maxDurationS) };
  holds.set(key, hold);
  return hold;
}

/**
 * A press made while the phone says it has no network (`online` is useOnline's reading; null, not yet known, counts as
 * online) that failed with no answer at all never left the phone (cross-exam round 49): holding it said the run "may
 * still be being written" when nothing was sent, and blocked the retry once the phone was back online. The screen's own
 * offline sentence says it instead.
 */
function neverSent(e: unknown, online: boolean | null): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  // use-online's isOffline rule (online === false), not imported: that module loads a native one, and this file stays testable.
  return online === false && typeof status !== 'number';
}

function stoppedLine(what: string): string {
  return `${what} stopped before it finished, so it is not asked for again until the server has let go of that run, and nothing is paid for twice.`;
}
function lostLine(what: string): string {
  return `${what} did not come back and may still be being written, so it is not asked for again until that run has had time to finish, and nothing is paid for twice.`;
}

/**
 * A lost press of a run that stores its result (review round 48): the session read card's "Read this call". Not kept
 * here, because the screen reads the stored result back before it offers the press again. A 504 or 408 is held until the
 * claim goes stale, and the claim lasts the server's own post-call run's window when that is longer (`holderMaxS`, as
 * withAiRunClaim's holderMaxSeconds); any other lost answer is held for the route's own time. A busy answer or a refusal
 * is null: the screen says those itself.
 */
export function lostRunHold(e: unknown, pressedAt: number, maxDurationS: number, holderMaxS: number, what: string, online: boolean | null = null): PhoneRunHold | null {
  // A busy answer (409) is neither timed out nor lost, so it comes out null below; the screen says it.
  if (neverSent(e, online)) return null;
  if (answerTimedOut(e)) return { line: stoppedLine(what), until: stoppedHoldUntil(pressedAt, Math.max(maxDurationS, holderMaxS)) };
  if (!answerLost(e)) return null;
  return { line: lostLine(what), until: busyHoldUntil(pressedAt, maxDurationS) };
}
