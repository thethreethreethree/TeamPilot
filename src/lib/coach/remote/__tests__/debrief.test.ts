import { describe, it, expect } from "vitest";
import { debriefMessage, parseDebriefFeedback } from "../debrief";

describe("Meeting Debrief parsing (Action Mode edits 2026-12-15)", () => {
  const T = "We can lock the price for two years.\nOkay, that sounds good.";
  it("keeps a quote only when the transcript has it (case and punctuation aside)", () => {
    const f = parseDebriefFeedback(JSON.stringify({ agree: [{ point: "Landed", quote: "okay that sounds GOOD" }], add: [{ point: "Missed", quote: "never said" }], next_time: "Ask first" }), T);
    expect(f).toEqual({ agree: [{ point: "Landed", quote: "okay that sounds GOOD" }], add: [{ point: "Missed", quote: null }], nextTime: "Ask first" });
  });
  it("an empty or broken answer is no answer", () => {
    expect(parseDebriefFeedback("not json", T)).toBeNull();
    expect(parseDebriefFeedback(JSON.stringify({ agree: [], add: [], next_time: "" }), T)).toBeNull();
  });
  it("the rep's words come before the transcript in what the coach reads", () => {
    const m = debriefMessage("I talked too much", [{ speaker: "agent", text: "hi" }, { speaker: "customer", text: "hello" }], "Pat");
    expect(m.indexOf("I talked too much")).toBeLessThan(m.indexOf("Rep: hi"));
    expect(m).toContain("Prospect: hello");
  });
});
