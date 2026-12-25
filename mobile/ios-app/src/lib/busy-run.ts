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
