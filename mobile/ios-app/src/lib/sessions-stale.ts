/**
 * "The sessions list is out of date" — said by a screen that changed a call, read by the list when it comes back.
 *
 * WHY (2026-12-10). The list re-fetches on focus only when its last read is over REFETCH_AFTER_MS old, so a rep who
 * opened a call, marked it Sold or renamed it, and came back within 15 seconds saw the old row — no outcome, the
 * "N calls have no outcome" line unchanged. The floor exists to stop a query on every glance; a write the rep just
 * made is the one time a glance must re-read. Module state, deliberately: both screens run in one JS context, and a
 * missed flag costs only the old 15-second behaviour.
 */
let stale = false;

/** Called after a write to a session reached the server. */
export function markSessionsStale(): void {
  stale = true;
}

/** True once per write: reading it clears it. */
export function takeSessionsStale(): boolean {
  const was = stale;
  stale = false;
  return was;
}
