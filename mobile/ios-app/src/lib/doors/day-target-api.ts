/**
 * Fetching today's door target. The reading rule lives in `day-target-view.ts`,
 * which imports nothing native so it can actually be tested.
 */
import { coachGet, coachPost } from '@/lib/coach-api';
import { authFailureOf } from '@/lib/auth-failure';
import { humanError } from '@/lib/error-message';
import { readDayTarget, type DayTargetResult } from './day-target-view';

/**
 * Fetch today's target for the device's own timezone.
 *
 * THE TIMEZONE IS SENT, NOT ASSUMED. The server decides which local day this is,
 * and a rep knocking at 11:50pm must land on the day they are actually working —
 * so the device's IANA zone goes with the request rather than letting the server
 * guess from a UTC clock.
 */
export async function fetchDayTarget(timeZone: string): Promise<DayTargetResult> {
  try {
    const payload = await coachGet<unknown>(
      `/api/coach/doorlog/day-target?tz=${encodeURIComponent(timeZone)}`,
    );
    const view = readDayTarget(payload);
    if (!view) return { ok: false, reason: 'failed' };
    return { ok: true, view };
  } catch (e) {
    const status = (e as { status?: number })?.status;
    // 503 is the documented "this migration has not rolled out here" answer.
    if (status === 503) return { ok: false, reason: 'unavailable' };
    if (status === 401 || status === 403 || status === 404) {
      return { ok: false, reason: 'needs-shim', why: authFailureOf(e) };
    }
    return {
      ok: false,
      reason: 'failed',
      // Only a sentence written for a person (our own, or the server's). A raw exception — "fetch failed:
      // UnexpectedException: The Internet connection appears to be offline", seen on Home 2026-12-08 — is dropped,
      // so the screen says what it knows through reachError instead of printing the native error.
      message: humanError(e, '') || undefined,
    };
  }
}


export type SetGoalResult =
  | { ok: true }
  | { ok: false; reason: 'unavailable' | 'failed'; message?: string };

/**
 * Save the rep's own sales goal for TODAY (0455). The server works out which day "today" is from the zone sent, the
 * same way the fetch above does, so the goal lands on the day the rep is looking at.
 */
export async function setTodayGoal(salesGoal: number, timeZone: string): Promise<SetGoalResult> {
  try {
    await coachPost<unknown>('/api/coach/doorlog/rep-goal/today', { salesGoal, tz: timeZone });
    return { ok: true };
  } catch (e) {
    const status = (e as { status?: number })?.status;
    // 503: the server is older than this feature. Said plainly rather than as a generic failure.
    if (status === 503) return { ok: false, reason: 'unavailable' };
    return {
      ok: false,
      reason: 'failed',
      // Only a sentence written for a person (our own, or the server's). A raw exception — "fetch failed:
      // UnexpectedException: The Internet connection appears to be offline", seen on Home 2026-12-08 — is dropped,
      // so the screen says what it knows through reachError instead of printing the native error.
      message: humanError(e, '') || undefined,
    };
  }
}
