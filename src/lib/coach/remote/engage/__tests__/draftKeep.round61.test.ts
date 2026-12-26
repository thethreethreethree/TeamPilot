// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { keepDraft, readKeptDraft, stepSignature, type KeptDraft } from "../draftKeep";

/** Review round 61: a kept Engage draft carries the step it was written for and is read back only for that step. */
afterEach(() => window.sessionStorage.clear());
const d = (o: Partial<KeptDraft> = {}): KeptDraft => ({ draft: "A draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "", ...o });

describe("draftKeep step signature", () => {
  it("names the step by kind, title and the flow's step count", () => {
    expect(stepSignature({ kind: "email", title: "Intro" }, 3)).toBe("email|Intro|3");
    expect(stepSignature({ kind: "call" }, 2)).toBe("call||2");
    expect(stepSignature(null, 2)).toBe("none|2");
    expect(stepSignature({ kind: "email", title: "Intro" }, 3)).not.toBe(stepSignature({ kind: "email", title: "Intro" }, 4));
  });
  it("allowed: read back for the same step, and when either side names no step", () => {
    keepDraft("e1:0", d({ step: "email|Intro|3" }));
    expect(readKeptDraft("e1:0", Date.now(), "email|Intro|3")?.draft).toBe("A draft");
    expect(readKeptDraft("e1:0")?.draft).toBe("A draft");
    keepDraft("e2:0", d());
    expect(readKeptDraft("e2:0", Date.now(), "email|Intro|3")?.draft).toBe("A draft");
  });
  it("refused: not read back for another step at the same position", () => {
    keepDraft("e1:0", d({ step: "email|Intro|3" }));
    expect(readKeptDraft("e1:0", Date.now(), "task|Call them|3")).toBeNull();
  });
});
