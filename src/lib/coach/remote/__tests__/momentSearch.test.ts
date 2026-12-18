import { describe, it, expect } from "vitest";
import { momentWindow, rankMoments, topicFor } from "../momentSearch";

/** Library → Find a moment (founder's Coaching mode edits, 2026-12-18): the question picks rubric skills, no model call. */
describe("topicFor", () => {
  it("the founder's own example: closing, with a teammate's name in the question", () => {
    const t = topicFor("Im struggling with closing. How does aaron close an account", ["Aaron Lee", "John Ramos"]);
    expect(t?.label).toBe("Close");
    expect(t?.elementIds.every((id) => id.startsWith("close."))).toBe(true);
    expect(t?.elementIds.length).toBeGreaterThan(3);
  });
  it("an objection is objection handling, not a whole section", () => {
    for (const q of ["price objection", "handling pushback", "customer says not interested"]) {
      expect(topicFor(q)?.elementIds).toEqual(["deliv.objectionHandling"]);
    }
  });
  it("an element named by its label", () => {
    // The door and the phone & video scorecards each have one; a call scored on either matches.
    expect(topicFor("the guided speed test")?.elementIds).toContain("disc.guidedSpeedTest");
    expect(topicFor("the guided speed test")?.elementIds.every((id) => /speedtest/i.test(id))).toBe(true);
  });
  it("a section by its everyday word", () => {
    expect(topicFor("my opening")?.label).toBe("Introduction");
    expect(topicFor("discovery questions")?.label).toContain("Discovery");
    expect(topicFor("my pace and tone")?.elementIds).toEqual(expect.arrayContaining(["deliv.pace", "deliv.tone"]));
  });
  it("a rep's own words for follow-ups and decision makers reach their rubric items", () => {
    for (const q of ["follow up next steps", "setting the next meeting", "how does John set an appointment"]) {
      expect(topicFor(q, ["John"])?.elementIds).toEqual(["bonus.hardFollowUp"]);
    }
    expect(topicFor("getting past the gatekeeper")?.elementIds).toEqual(["bonus.decisionMakerJoins", "bonus.nonDecisionMakerSave"]);
    expect(topicFor("the wife has to decide")?.elementIds).toEqual(["bonus.decisionMakerJoins", "bonus.nonDecisionMakerSave"]);
  });

  it("no scorecard skill → null, never a guess", () => {
    expect(topicFor("weather in Dallas")).toBeNull();
    // No rubric item for these, so they fall back to the words said on the call.
    expect(topicFor("urgency")).toBeNull();
    expect(topicFor("competitor comparison")).toBeNull();
    expect(topicFor("aaron", ["Aaron Lee"])).toBeNull();
  });
});

describe("momentWindow", () => {
  it("starts three seconds early and runs a minute, never before 0 or past the end", () => {
    expect(momentWindow(123)).toEqual({ startMs: 120_000, endMs: 180_000 });
    expect(momentWindow(1)).toEqual({ startMs: 0, endMs: 60_000 });
    expect(momentWindow(100, 130)).toEqual({ startMs: 97_000, endMs: 130_000 });
  });
});

describe("rankMoments", () => {
  it("hit before partial, then more points, then newer", () => {
    const r = rankMoments([
      { id: "p", grade: "partial", points: 3, at: "2026-12-10" },
      { id: "h-old", grade: "hit", points: 3, at: "2026-12-01" },
      { id: "h-new", grade: "hit", points: 3, at: "2026-12-12" },
      { id: "h-big", grade: "hit", points: 4, at: "2026-11-01" },
    ]);
    expect(r.map((x) => x.id)).toEqual(["h-big", "h-new", "h-old", "p"]);
  });
});
