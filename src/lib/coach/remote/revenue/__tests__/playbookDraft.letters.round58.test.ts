import { describe, it, expect } from "vitest";
import { parseDraft, type DraftCall } from "../playbookDraft";

// Supervisor round 58: a draft's letters can't be edited, so two elements never share one.
const call: DraftCall = {
  sessionId: "a",
  dealId: "d1",
  outcome: "won",
  startedAt: "2026-12-01T10:00:00Z",
  day: "2026-12-01",
  lines: [0, 1, 2].map((seq) => ({ seq, speaker: "customer", text: `t${seq}`, atMs: null })),
};
const el = (name: string, letter?: string) => ({ ...(letter ? { letter } : {}), name, question: "?", established: "e", cites: [{ call: "C1", seq: 1 }] });
const letters = (els: unknown[]) => parseDraft(JSON.stringify({ elements: els }), [call])!.elements.map((e) => e.letter);

describe("draft letters are unique (round 58)", () => {
  it("names with the same first letter get the name's first two letters", () => {
    expect(letters([el("Budget"), el("Buyer")])).toEqual(["B", "BU"]);
  });
  it("the model's own repeated letter is made unique", () => {
    expect(letters([el("Decision criteria", "D"), el("Process", "D")])).toEqual(["D", "PR"]);
  });
  it("falls back to the label with a digit when the name's letters are taken too", () => {
    expect(letters([el("Bu", "B"), el("Bu", "BU"), el("Bu", "B")])).toEqual(["B", "BU", "B2"]);
  });
  it("a dropped element does not reserve its letter", () => {
    const els = [{ ...el("Budget"), cites: [] }, el("Buyer")];
    expect(letters(els)).toEqual(["B"]);
  });
  it("distinct letters stay as given", () => {
    expect(letters([el("Metrics", "M"), el("Economic buyer", "EB")])).toEqual(["M", "EB"]);
  });
});
