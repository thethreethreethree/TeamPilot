import { describe, it, expect } from "vitest";
import { parseDraft, type DraftCall } from "../playbookDraft";

/**
 * cx58 proof: a citation with no line number is not a citation. Transcript lines are numbered from 0 (0208: "seq 0..N"),
 * and Number(null) === 0, Number("") === 0, Number(false) === 0, so a model cite of {"call": "C1", "seq": null} (the
 * usual JSON for "no line") is kept as a cite of line 0, and an element resting on no line is shown with "Heard on calls
 * of 1 of N won deals". The parse's own header says an element with no real line is dropped.
 */
const call = (sessionId: string, outcome: "won" | "lost", dealId: string): DraftCall => ({
  sessionId,
  dealId,
  outcome,
  startedAt: "2026-12-01T10:00:00Z",
  day: "2026-12-01",
  lines: [0, 1, 2].map((seq) => ({ seq, speaker: "customer", text: `t${seq}`, atMs: null })),
});
const calls = [call("a", "won", "d1"), call("z", "lost", "d9")];
const el = (cites: unknown[]) => ({ letter: "M", name: "Metrics", question: "What result?", established: "e", cites });

describe("parseDraft drops cites that name no line (cx58)", () => {
  for (const seq of [null, "", false]) {
    it(`an element whose only cite has seq ${JSON.stringify(seq)} is no element`, () => {
      expect(parseDraft(JSON.stringify({ elements: [el([{ call: "C1", seq }])] }), calls)).toBeNull();
    });
  }
  it("a lost-deal pattern whose only cite has seq null is no pattern", () => {
    const d = parseDraft(JSON.stringify({ elements: [el([{ call: "C1", seq: 1 }])], failures: [{ text: "p", cites: [{ call: "C2", seq: null }] }] }), calls)!;
    expect(d.failures).toEqual([]);
  });
});
