import { describe, it, expect } from "vitest";
import { addBusinessDays, replayEnrolment, type Step } from "../flows";

/**
 * Business days are the company's (review 2026-12-14). Friday 17:00 in Los Angeles is Saturday 01:00 UTC: judged in
 * UTC the step fell due on the rep's Sunday; judged in the company's zone Friday is a weekday and the step is due then.
 */
const FRI_5PM_LA = "2026-12-12T01:00:00.000Z"; // Fri 11 Dec 17:00 America/Los_Angeles = Sat 12 Dec 01:00 UTC

describe("business days in the company's time zone", () => {
  it("a 0-day step enrolled Friday evening on the west coast is due then, not on Sunday", () => {
    expect(addBusinessDays(FRI_5PM_LA, 0, "America/Los_Angeles")).toBe(FRI_5PM_LA);
    expect(addBusinessDays(FRI_5PM_LA, 0)).toBe("2026-12-14T01:00:00.000Z"); // the old UTC rule: Sunday 17:00 local
  });
  it("one business day from Friday evening lands on Monday evening, local", () => {
    expect(addBusinessDays(FRI_5PM_LA, 1, "America/Los_Angeles")).toBe("2026-12-15T01:00:00.000Z"); // Mon 14 Dec 17:00 LA
  });
  it("an unknown zone reads as UTC", () => {
    expect(addBusinessDays(FRI_5PM_LA, 0, "Not/AZone")).toBe(addBusinessDays(FRI_5PM_LA, 0));
  });
  it("the replay uses the zone it is given", () => {
    const steps: Step[] = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }];
    expect(replayEnrolment(steps, FRI_5PM_LA, [], "America/Los_Angeles").dueAt).toBe(FRI_5PM_LA);
  });
});
