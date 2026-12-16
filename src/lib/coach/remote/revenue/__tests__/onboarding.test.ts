import { describe, it, expect } from "vitest";
import { DEFAULT_ONBOARDING_STEPS, onboardingProgress, onboardingStatus, stepsOf, wonAtOf } from "../onboarding";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

describe("stepsOf", () => {
  it("uses the company's list when it has one", () => expect(stepsOf(["Kickoff", " Live "])).toEqual(["Kickoff", "Live"]));
  it("falls back to the default when there is none or it is unreadable", () => {
    expect(stepsOf(null)).toEqual([...DEFAULT_ONBOARDING_STEPS]);
    expect(stepsOf([1, ""])).toEqual([...DEFAULT_ONBOARDING_STEPS]);
  });
});

describe("onboardingProgress", () => {
  const steps = ["Kickoff", "Set up", "Live"];
  it("the newest mark per step decides, case and spaces ignored", () => {
    const p = onboardingProgress(steps, [
      { step: "kickoff", done: true, created_at: daysAgo(5) },
      { step: "Kickoff ", done: false, created_at: daysAgo(3) },
      { step: "Set up", done: true, created_at: daysAgo(2) },
    ]);
    expect(p.steps.map((s) => s.done)).toEqual([false, true, false]);
    expect(p).toMatchObject({ done: 1, total: 3, lastDoneAt: daysAgo(2) });
  });
  it("a mark for a step no longer on the list counts for nothing", () => {
    expect(onboardingProgress(steps, [{ step: "Old step", done: true, created_at: daysAgo(1) }]).done).toBe(0);
  });
});

describe("onboardingStatus", () => {
  const progress = (done: number, lastDoneAt: string | null) => ({ steps: [], done, total: 3, lastDoneAt });
  it("an account with no won deal is not onboarding", () => expect(onboardingStatus({ wonDeals: 0, wonAt: daysAgo(1), progress: progress(0, null) }, NOW)).toBe("none"));
  it("every step done is complete, however long ago", () => expect(onboardingStatus({ wonDeals: 1, wonAt: daysAgo(90), progress: progress(3, daysAgo(60)) }, NOW)).toBe("complete"));
  it("a step marked within 14 days is onboarding", () => expect(onboardingStatus({ wonDeals: 1, wonAt: daysAgo(40), progress: progress(1, daysAgo(10)) }, NOW)).toBe("onboarding"));
  it("nothing marked for more than 14 days since the later clock is stalled", () => expect(onboardingStatus({ wonDeals: 1, wonAt: daysAgo(40), progress: progress(1, daysAgo(20)) }, NOW)).toBe("stalled"));
  it("a recent win with nothing marked is onboarding, an old one is stalled", () => {
    expect(onboardingStatus({ wonDeals: 1, wonAt: daysAgo(3).slice(0, 10), progress: progress(0, null) }, NOW)).toBe("onboarding");
    expect(onboardingStatus({ wonDeals: 1, wonAt: daysAgo(30).slice(0, 10), progress: progress(0, null) }, NOW)).toBe("stalled");
  });
  it("with no clock at all it never guesses stalled", () => expect(onboardingStatus({ wonDeals: 2, wonAt: null, progress: progress(0, null) }, NOW)).toBe("onboarding"));
});

describe("wonAtOf", () => {
  it("is the latest close date of a won deal", () => {
    expect(wonAtOf([{ status: "won", close_date: "2026-11-01" }, { status: "won", close_date: "2026-12-01" }, { status: "lost", close_date: "2026-12-10" }])).toBe("2026-12-01");
  });
  it("is null with no dated won deal", () => expect(wonAtOf([{ status: "won", close_date: null }, { status: "open", close_date: "2026-12-01" }])).toBeNull());
});
