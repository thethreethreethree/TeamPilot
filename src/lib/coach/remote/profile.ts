/**
 * The rep's Profile in Coaching mode (founder revision 2026-12-13: "first page should be the profile section of reps
 * on the door-to-door manager dashboard", minus the door-only tiles). THE RULES, stated so they can be checked:
 *
 *   · Green is earned, never decoration (Chris asked for more green; the advice tied it to a target): a score is green
 *     at or above GREEN_FROM of its maximum, a section bar the same; a positive bonus is green; violations are red only
 *     when there are any. Below the target is neutral, not red — red is kept for the real problems.
 *   · Doing well: up to TOP rubric elements hit at least WELL_HIT_RATE of the time, graded on MIN_GRADED+ calls,
 *     most-often-hit first (ties: the bigger element first).
 *   · Coaching focus: up to TOP elements missed at least FOCUS_MISS_RATE of the time, graded on MIN_GRADED+ calls,
 *     most-often-missed first (ties: the bigger element first) — the points most worth winning back.
 *   · Close rate: calls marked sold, of the scored calls that carry an outcome; null when none carries one.
 * Pure.
 */
export const GREEN_FROM = 0.7;
export const WELL_HIT_RATE = 0.7;
export const FOCUS_MISS_RATE = 0.5;
export const MIN_GRADED = 2;
export const TOP = 3;

export type ElementLite = { elementId: string; label: string; maxPoints: number; hitRate: number; missedRate: number; gradedIn: number };

export function profileHighlights<T extends ElementLite>(elements: T[]): { well: T[]; focus: T[] } {
  const enough = elements.filter((e) => e.gradedIn >= MIN_GRADED);
  const well = enough.filter((e) => e.hitRate >= WELL_HIT_RATE).sort((a, b) => b.hitRate - a.hitRate || b.maxPoints - a.maxPoints).slice(0, TOP);
  const focus = enough.filter((e) => e.missedRate >= FOCUS_MISS_RATE).sort((a, b) => b.missedRate - a.missedRate || b.maxPoints - a.maxPoints).slice(0, TOP);
  return { well, focus };
}

/** Whether a value earns green against its maximum. */
export const isGreen = (value: number, max: number) => max > 0 && value / max >= GREEN_FROM;

export function closeRate(o: { sold: number; withOutcome: number }): number | null {
  return o.withOutcome > 0 ? o.sold / o.withOutcome : null;
}
