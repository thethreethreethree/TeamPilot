import { describe, it, expect } from "vitest";
import { parseDraft, type DraftCall } from "../playbookDraft";

/** cx58 pins (pass on the code as written): invented lines dropped, counts from surviving cites only, per deal. */
const call = (sessionId: string, outcome: "won" | "lost", dealId: string): DraftCall => ({
  sessionId, dealId, outcome, startedAt: "2026-12-01T10:00:00Z", day: "2026-12-01",
  lines: [1, 2].map((seq) => ({ seq, speaker: "customer", text: `t${seq}`, atMs: null })),
});
// C1,C2 won (deals d1,d2); C3,C4 lost (deals d8,d9)
const calls = [call("a", "won", "d1"), call("b", "won", "d2"), call("y", "lost", "d8"), call("z", "lost", "d9")];
const el = (cites: unknown[]) => ({ letter: "M", name: "Metrics", question: "What result?", established: "e", cites });
const one = (raw: unknown) => parseDraft(JSON.stringify(raw), calls);

describe("parseDraft pins (cx58)", () => {
  it("an element cited only on lost-deal calls is no element", () => {
    expect(one({ elements: [el([{ call: "C3", seq: 1 }])] })).toBeNull();
  });
  it("a line that isn't on the call, or a call that wasn't given, is dropped and not counted", () => {
    const d = one({ elements: [el([{ call: "C1", seq: 1 }, { call: "C2", seq: 99 }, { call: "C9", seq: 1 }, { call: "C3", seq: 7 }])] })!;
    expect(d.elements[0]).toMatchObject({ won: 1, lost: 0 });
    expect(d.elements[0]!.cites).toEqual([{ sessionId: "a", seq: 1, atMs: null }]);
  });
  it("counts deals: two lines on one lost call count one lost deal", () => {
    const d = one({ elements: [el([{ call: "C1", seq: 1 }, { call: "C3", seq: 1 }, { call: "C3", seq: 2 }])] })!;
    expect(d.elements[0]).toMatchObject({ won: 1, lost: 1 });
  });
  it("a pattern keeps only lost-deal lines; one with only won-deal lines is dropped", () => {
    const d = one({ elements: [el([{ call: "C1", seq: 1 }])], failures: [{ text: "p", cites: [{ call: "C1", seq: 1 }, { call: "C4", seq: 2 }] }, { text: "q", cites: [{ call: "C2", seq: 1 }] }] })!;
    expect(d.failures).toEqual([{ text: "p", lost: 1, cites: [{ sessionId: "z", seq: 2, atMs: null }] }]);
  });
});
