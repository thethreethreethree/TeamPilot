import { describe, it, expect } from "vitest";
import { isUpcoming, meetingWhen, preMeetingQuestion } from "../preMeetingDraft";

/** C-AI-47: the booked call in words (its saved calendar date), upcoming means today or later, and the question's rules. */
describe("preMeetingDraft", () => {
  it("says the saved date and time in words", () => {
    expect(meetingWhen("2026-12-15", "14:00:00")).toBe("Tuesday 15 December at 14:00");
    expect(meetingWhen("2026-12-15", null)).toBe("Tuesday 15 December");
  });
  it("upcoming is today or later; no date is not upcoming", () => {
    expect(isUpcoming("2026-12-14", "2026-12-14")).toBe(true);
    expect(isUpcoming("2026-12-13", "2026-12-14")).toBe(false);
    expect(isUpcoming(null, "2026-12-14")).toBe(false);
  });
  it("writes as the rep to the named contact, with the time, and forbids invention and links", () => {
    const q = preMeetingQuestion({ contactName: "Dana", when: "Tuesday 15 December at 14:00" });
    expect(q).toContain("booked for Tuesday 15 December at 14:00");
    expect(q).toContain("TO Dana");
    expect(q).toContain("Never invent a price");
    expect(q).toContain("Add no link.");
    expect(preMeetingQuestion({ contactName: null, when: "x" })).toContain("TO the customer");
  });
});
