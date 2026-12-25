import { describe, expect, it } from "vitest";
import { getRecoverySteps, STILL_BLOCKED_STEP, type BrowserKind } from "../micPermission";

// The steps sat under a Try again button that asks for the microphone again in place, and told the visitor to refresh
// the page, which clears what they typed in the message box (sweep 2026-12-25).
const ALL: BrowserKind[] = ["chrome", "edge", "android-chrome", "safari-desktop", "safari-ios", "firefox", "unknown"];

describe("microphone recovery steps", () => {
  it.each(ALL)("%s: points at Try again and never says to reload before it", (b) => {
    const steps = getRecoverySteps(b);
    expect(steps.some((s) => s.includes("press Try again below"))).toBe(true);
    const tryAt = steps.findIndex((s) => s.includes("press Try again below"));
    steps.slice(0, -1).forEach((s) => expect(s).not.toMatch(/\b(refresh|reload)/i));
    expect(tryAt).toBeLessThan(steps.length - 1);
  });

  it.each(ALL)("%s: the last step warns that a reload clears the message box", (b) => {
    const steps = getRecoverySteps(b);
    expect(steps[steps.length - 1]).toBe(STILL_BLOCKED_STEP);
    expect(STILL_BLOCKED_STEP).toContain("Send anything you have typed first");
    expect(STILL_BLOCKED_STEP).toContain("a reload clears the message box");
  });
});
