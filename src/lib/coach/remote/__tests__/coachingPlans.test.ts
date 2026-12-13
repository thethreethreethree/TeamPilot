import { describe, it, expect } from "vitest";
import { planProgress, side, validDueOn } from "../coachingPlans";

/** C-ENAB-40: a plan's progress is the rep's grades on its item before vs since — a side needs 3 grades; a partial is ½. */
describe("coaching plan progress", () => {
  it("needs 3 grades on a side; unknown grades don't count", () => {
    expect(side(["missed", "hit"])).toBeNull();
    expect(side(["missed", "hit", "n/a"])).toBeNull();
    expect(side(["missed", "partial", "hit"])).toEqual({ graded: 3, misses: 1, partials: 1, rate: 0.5 });
  });
  it("better, worse and same by at least a tenth; no trend when a side is short", () => {
    expect(planProgress(["missed", "missed", "missed", "hit"], ["hit", "hit", "missed"]).trend).toBe("better");
    expect(planProgress(["hit", "hit", "hit"], ["missed", "hit", "hit"]).trend).toBe("worse");
    expect(planProgress(Array(10).fill("hit").concat([]), ["hit", "hit", "hit"]).trend).toBe("same");
    const short = planProgress(["missed", "missed", "missed"], ["hit"]);
    expect(short.since).toBeNull();
    expect(short.trend).toBeNull();
  });
  it("reads only the newest 10 on each side", () => {
    const p = planProgress([...Array(10).fill("hit"), "missed", "missed"], ["hit", "hit", "hit"]);
    expect(p.before?.graded).toBe(10);
    expect(p.before?.misses).toBe(0);
  });
  it("a due day is a real day from today to a year ahead", () => {
    const now = Date.parse("2026-12-14T12:00:00Z");
    expect(validDueOn("2026-12-14", now)).toBe(true);
    expect(validDueOn("2027-06-01", now)).toBe(true);
    // The manager's own today may be UTC's yesterday (the Americas after 00:00 UTC); two days back never is.
    expect(validDueOn("2026-12-13", now)).toBe(true);
    expect(validDueOn("2026-12-12", now)).toBe(false);
    expect(validDueOn("2028-01-01", now)).toBe(false);
    expect(validDueOn("2026-02-30", now)).toBe(false);
    expect(validDueOn("tomorrow", now)).toBe(false);
  });
});
