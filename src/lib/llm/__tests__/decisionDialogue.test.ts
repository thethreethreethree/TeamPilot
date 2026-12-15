import { describe, it, expect } from "vitest";
import { parseDecisionDialogue, storedDecisionDialogue } from "../decisionDialogue";

const full = { engagement: "You named the handoff.", addedPerspective: "", suggestion: { action: "Pair them", why: "It halves the wait." }, comparison: "Close to yours." };

describe("parseDecisionDialogue — a fresh model reply", () => {
  it("keeps a complete reply (perspective may be empty), fenced or not", () => {
    expect(parseDecisionDialogue(JSON.stringify(full))).toEqual(full);
    expect(parseDecisionDialogue("```json\n" + JSON.stringify(full) + "\n```")).toEqual(full);
  });

  it("refuses a reply missing any part the card shows", () => {
    expect(parseDecisionDialogue(JSON.stringify({ ...full, suggestion: undefined }))).toBeNull();
    expect(parseDecisionDialogue(JSON.stringify({ ...full, suggestion: { action: "x" } }))).toBeNull();
    expect(parseDecisionDialogue(JSON.stringify({ ...full, engagement: "  " }))).toBeNull();
    expect(parseDecisionDialogue(JSON.stringify({ ...full, comparison: 3 }))).toBeNull();
  });

  it("refuses non-JSON, a cut-off reply, and JSON that is not an object", () => {
    expect(parseDecisionDialogue("Sure! Here is")).toBeNull();
    expect(parseDecisionDialogue(JSON.stringify(full).slice(0, 40))).toBeNull();
    expect(parseDecisionDialogue("null")).toBeNull();
    expect(parseDecisionDialogue("[]")).toBeNull();
  });

  it("drops keys the card does not use", () => {
    expect(parseDecisionDialogue(JSON.stringify({ ...full, extra: "x" }))).toEqual(full);
  });
});

describe("storedDecisionDialogue — a row already saved", () => {
  it("reads missing parts as empty text instead of crashing", () => {
    expect(storedDecisionDialogue({ engagement: "e" })).toEqual({ engagement: "e", addedPerspective: "", suggestion: { action: "", why: "" }, comparison: "" });
  });
  it("null and non-objects stay null", () => {
    expect(storedDecisionDialogue(null)).toBeNull();
    expect(storedDecisionDialogue("x")).toBeNull();
    expect(storedDecisionDialogue([])).toBeNull();
  });
});
