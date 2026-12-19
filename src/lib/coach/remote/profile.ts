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

/**
 * "What I need to work on" (Coaching mode edits PDF, 2026-12-20): the door-to-door manager board's "What the team needs to
 * work on" cards, for the rep's own calls. THE RULE, so it can be checked: a section's points left is its maximum minus
 * the rep's average in it; up to TOP sections with points left, most points left first (ties: the bigger section first).
 * In each, the items that lose the rep the most points per call (maximum minus the item's average), most first, up to
 * TOP — only items graded on a call that lose points. Read from the scores alone, no model call, so it cannot invent a
 * reason; a section's card names its biggest item. Pure.
 */
export type WorkOnItem = { elementId: string; label: string; maxPoints: number; hitRate: number; partialRate: number; missedRate: number; gradedIn: number; avgPoints: number };
export type WorkOn = { rank: number; sectionId: string; sectionLabel: string; max: number; mine: number; pointsLeft: number; items: WorkOnItem[] };

const r1 = (n: number) => Math.round(n * 10) / 10;

export function myPriorities<T extends WorkOnItem & { section: string }>(
  sections: ReadonlyArray<{ id: string; label: string; maxPoints: number }>,
  sectionAverages: Record<string, number | undefined>,
  elements: T[],
): WorkOn[] {
  return sections
    .map((s) => {
      const mine = r1(sectionAverages[s.id] ?? 0);
      const items = elements
        .filter((e) => e.section === s.id && e.gradedIn > 0 && e.maxPoints - e.avgPoints > 0)
        .sort((a, b) => b.maxPoints - b.avgPoints - (a.maxPoints - a.avgPoints) || b.maxPoints - a.maxPoints)
        .slice(0, TOP);
      return { sectionId: s.id, sectionLabel: s.label, max: s.maxPoints, mine, pointsLeft: r1(Math.max(0, s.maxPoints - mine)), items };
    })
    .filter((w) => w.pointsLeft > 0)
    .sort((a, b) => b.pointsLeft - a.pointsLeft || b.max - a.max)
    .slice(0, TOP)
    .map((w, i) => ({ rank: i + 1, ...w }));
}
