/**
 * A paid run that another press is already doing (review round 43).
 *
 * The after-pitch and dissect routes answer 409 with `building: true` when a run for the same call holds its claim:
 * nothing was paid for, and that run stores its own result. Pressing the paid button again once it had stored paid
 * twice. So the screen says the route's sentence and offers Check again, which only reads.
 *
 * Kept apart from `coach-api` (which imports a native module) so it can be tested.
 */
export const BUSY_RUN_LINE = 'This is still being worked on. Check again in a minute.';

/** The route's sentence when the error says another run is already going, else null. */
export function busyRunMessage(e: unknown): string | null {
  const err = e as { status?: unknown; building?: unknown; message?: unknown } | null;
  if (!err || err.status !== 409 || err.building !== true) return null;
  const said = typeof err.message === 'string' ? err.message.trim() : '';
  return said && !/^HTTP \d+$/.test(said) ? said : BUSY_RUN_LINE;
}

/**
 * How long a busy answer holds the paid button (review round 45), the web's rule (src/lib/http/lostAnswer.ts).
 *
 * Check again used to read straight away and, finding nothing yet, put the paid button back while the run already
 * going was still on its way; the press got 409 again, and again, in a loop. A read that shows nothing new now keeps the
 * card on the busy line until the pressed route's maxDuration plus this margin has passed since the press. Only a read
 * after that, still showing nothing, offers the paid press again.
 */
export const LOST_MARGIN_MS = 15_000;
/** The dissect route's maxDuration (src/app/api/coach/sales-session/dissect/route.ts). */
export const DISSECT_MAX_S = 60;
/** The after-pitch route's maxDuration (src/app/api/coach/sales-session/[id]/after-pitch/route.ts). */
export const AFTER_PITCH_MAX_S = 300;
/**
 * The longest any holder of a call's dissect run claim can run (src/lib/coach/v5/sessionRunWindow.ts). A busy answer
 * to a dissect press can come from the post-call run the server started itself, which may go on for this long, so the
 * read card holds its paid button for this window, not the press route's own 60 s (review round 46).
 */
export const SESSION_RUN_HOLDER_MAX_S = 300;

/**
 * How long a run claim outlives its route's maxDuration before the server clears it as left by a run that died (the
 * web's CLAIM_STALE_MARGIN_MS in src/lib/http/lostAnswer.ts; a test keeps them equal). A 504 or 408 is the platform
 * stopping the run before it released its claim, so the claim stays this long past maxDuration (review round 47).
 */
export const CLAIM_STALE_MARGIN_MS = 60_000;

/** When the hold after a 504 or 408 ends: the server's claim has gone stale, plus the margin. */
export function stoppedHoldUntil(pressedAt: number, maxDurationS: number): number {
  return pressedAt + maxDurationS * 1000 + CLAIM_STALE_MARGIN_MS + LOST_MARGIN_MS;
}

/** When the hold ends, for a press at `pressedAt` (ms) of a route whose maxDuration is `maxDurationS`. */
export function busyHoldUntil(pressedAt: number, maxDurationS: number): number {
  return pressedAt + maxDurationS * 1000 + LOST_MARGIN_MS;
}

/**
 * What a read that worked decides while a busy answer may still hold the button: `landed` when it shows the result
 * (show it), `held` when it shows nothing yet and the hold has not ended (stay on the busy line), `free` otherwise (the
 * card as usual, paid button included). `holdUntil` is null when no busy answer is holding anything.
 */
export function busyCheck(landed: boolean, holdUntil: number | null, now: number = Date.now()): 'landed' | 'held' | 'free' {
  if (landed) return 'landed';
  return holdUntil !== null && now < holdUntil ? 'held' : 'free';
}

/**
 * Whether the server wrote a sentence: not empty, not the client's own "HTTP 504", not a framework page (HTML, or a
 * platform notice that does not end like a sentence). The coach-api client puts a non-JSON body into the message, so a
 * gateway's plain-text or HTML 5xx is not a sentence (review round 48: shared by every phone paid-run hold).
 */
export function isServerSentence(message: unknown): boolean {
  const said = typeof message === 'string' ? message.trim() : '';
  if (!said || /^HTTP \d+$/.test(said) || said.includes('<')) return false;
  return /[.!?]["')]?$/.test(said);
}
