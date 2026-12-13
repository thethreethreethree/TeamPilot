/**
 * Account activity level (revenue Phase 4, 0375; Gong F21.4): High / Medium / Low / Inactive over a window, from the
 * two-way calls (the customer spoke) on the account's deals. Gong doesn't publish its formula, so ours is stated here
 * (plan R5): the window is cut into four quarters weighted 1.0, 0.8, 0.6, 0.4; within a quarter each extra call adds
 * half what the one before added (diminishing returns). One two-way call in every quarter scores exactly 50.
 */
const DAY = 86_400_000;
export type Window = 21 | 90 | 180 | 365;
export type Level = "high" | "medium" | "low" | "inactive";

export function activityScore(twoWayCallsIso: string[], todayIso: string, window: Window): number {
  const today = Date.parse(todayIso.length === 10 ? `${todayIso}T12:00:00Z` : todayIso);
  const size = window / 4;
  let score = 0;
  for (let b = 0; b < 4; b++) {
    const n = twoWayCallsIso.filter((d) => {
      const ago = (today - Date.parse(d)) / DAY;
      return ago >= b * size && ago < (b + 1) * size;
    }).length;
    score += (1 - b * 0.2) * (1 - 0.5 ** n);
  }
  return Math.round((score / 2.8) * 100);
}

export function activityLevel(score: number): Level {
  if (score >= 50) return "high";
  if (score >= 25) return "medium";
  if (score > 0) return "low";
  return "inactive";
}

/**
 * Disengaging (Gong gap C-ACCT-10: "flags accounts showing signs of disengagement"). THE RULE, stated so it can be
 * checked — a drop against the account's OWN recent past, not a fixed bar a small account could never meet:
 *   · it is a live relationship: an open deal, or a customer (a won deal) — a lost-only account is not disengaging;
 *   · it WAS engaged: at least DISENGAGE_MIN_BEFORE two-way calls between DISENGAGE_QUIET_DAYS and
 *     DISENGAGE_BEFORE_DAYS ago;
 *   · it has gone quiet: no two-way call and no logged customer reply or meeting in the last DISENGAGE_QUIET_DAYS.
 * Returns the days since the last contact and the calls in the earlier window, or null. Pure.
 */
export const DISENGAGE_QUIET_DAYS = 30;
export const DISENGAGE_BEFORE_DAYS = 120;
export const DISENGAGE_MIN_BEFORE = 2;
export type Disengaging = { quietDays: number; callsBefore: number };

export function disengaging(a: { twoWayCallsIso: string[]; lastReplyAt: string | null; openDeals: number; wonDeals: number }, todayIso: string): Disengaging | null {
  if (a.openDeals <= 0 && a.wonDeals <= 0) return null;
  const today = Date.parse(todayIso);
  const ago = (iso: string) => (today - Date.parse(iso)) / DAY;
  const calls = a.twoWayCallsIso.filter((c) => Number.isFinite(Date.parse(c)));
  const before = calls.filter((c) => ago(c) >= DISENGAGE_QUIET_DAYS && ago(c) < DISENGAGE_BEFORE_DAYS).length;
  if (before < DISENGAGE_MIN_BEFORE) return null;
  const recent = [...calls, ...(a.lastReplyAt && Number.isFinite(Date.parse(a.lastReplyAt)) ? [a.lastReplyAt] : [])];
  if (recent.some((c) => ago(c) < DISENGAGE_QUIET_DAYS)) return null;
  const last = Math.min(...recent.map(ago));
  return { quietDays: Math.floor(last), callsBefore: before };
}
