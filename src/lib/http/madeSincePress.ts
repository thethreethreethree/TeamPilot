/**
 * Whether a record a re-read shows was made by a press whose answer was lost, judged by its creation time when the list
 * from before the press never loaded (sweep 2026-12-25). Without this, a record with the same name could be this press
 * or an earlier one, and the person was asked to decide ("unclear").
 *
 * The record's time is the server's clock and the press time is this browser's, so a margin allows for the two
 * disagreeing: a record made up to CLOCK_SKEW_MS before the press still counts as this press. Returns null when the time
 * cannot be read, and then the caller stays "unclear".
 */
export const CLOCK_SKEW_MS = 2 * 60_000;

export function madeSincePress(createdAt: string | null | undefined, pressedAt: number): boolean | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t) || !Number.isFinite(pressedAt)) return null;
  return t >= pressedAt - CLOCK_SKEW_MS;
}
