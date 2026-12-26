import { describe, it, expect } from "vitest";
import { parseDraft, type DraftCall } from "../playbookDraft";

// Cross-exam round 59: the three-letter and later-digit fallbacks of a draft's unique letters.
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

describe("draft letters fall back in order (round 59)", () => {
  it("takes the name's first three letters when its first two are taken", () => {
    expect(letters([el("Budget"), el("Buyer", "BU"), el("Buzz", "B")])).toEqual(["B", "BU", "BUZ"]);
  });
  it("counts the digit up past 2", () => {
    expect(letters([el("Bu", "B"), el("Bu", "BU"), el("Bu", "B"), el("Bu", "B"), el("Bu", "B")])).toEqual(["B", "BU", "B2", "B3", "B4"]);
  });
});
