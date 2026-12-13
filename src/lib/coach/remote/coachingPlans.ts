import { MIN_GRADED, RECENT_SCORED } from "./repNeeds";

/**
 * Coaching plans (C-ENAB-40, migration 0509). Whether a plan is working is read from the rep's scored calls — never
 * from anyone's say-so (§3.5: consequence, not agreement): how often they missed the plan's rubric item on their last
 * RECENT_SCORED scored phone/video calls BEFORE the plan started, against their scored calls SINCE (the newest
 * RECENT_SCORED, up to the day the plan ended if it has). A side needs MIN_GRADED grades on that item or it says so —
 * two calls are not a pattern (§3.4). A miss counts 1, a partial ½, as repNeeds counts it. Pure.
 */
export const PLAN_GOAL_MAX = 500;
/** Open plans a rep may have at once — a plan is a focus, and many at once are none. */
// Mirrored by 0513's trigger (rss_coaching_plan_open_cap), which holds it against two saves at once. Keep them equal.
export const OPEN_PLANS_MAX = 3;

export type Side = { graded: number; misses: number; partials: number; rate: number } | null;
export type Progress = { before: Side; since: Side; trend: "better" | "worse" | "same" | null };

export function side(grades: string[]): Side {
  const g = grades.filter((x) => x === "hit" || x === "partial" || x === "missed");
  if (g.length < MIN_GRADED) return null;
  const misses = g.filter((x) => x === "missed").length;
  const partials = g.filter((x) => x === "partial").length;
  return { graded: g.length, misses, partials, rate: (misses + partials / 2) / g.length };
}

/** A change under a tenth of the calls is "same": one call either way is not a trend. */
export const TREND_MIN = 0.1;

export function planProgress(before: string[], since: string[]): Progress {
  const b = side(before.slice(0, RECENT_SCORED));
  const s = side(since.slice(0, RECENT_SCORED));
  const trend = b && s ? (b.rate - s.rate >= TREND_MIN ? "better" : s.rate - b.rate >= TREND_MIN ? "worse" : "same") : null;
  return { before: b, since: s, trend };
}

/**
 * YYYY-MM-DD, a real day, not before today and within a year. "Today" is the manager's own day, which the server
 * doesn't know: every place on Earth is within a day of UTC, so yesterday (UTC) is allowed too — a manager in the
 * Americas picking their today after 00:00 UTC is not refused (review 2026-12-14).
 */
export function validDueOn(v: unknown, now = Date.now()): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return false;
  const today = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
  return t >= today - 86_400_000 && t <= today + 366 * 86_400_000;
}
