// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { keepDraft, readKeptDraft, stepSignature, type KeptDraft } from "../draftKeep";

/** Review round 61: a kept Engage draft carries the step it was written for and is read back only for that step. */
afterEach(() => window.sessionStorage.clear());
const d = (o: Partial<KeptDraft> = {}): KeptDraft => ({ draft: "A draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "", ...o });

describe("draftKeep step signature", () => {
  it("names the step by kind and title, not the flow's step count (supervisor round 62)", () => {
    expect(stepSignature({ kind: "email", title: "Intro" })).toBe("email|Intro");
    expect(stepSignature({ kind: "call" })).toBe("call|");
    expect(stepSignature(null)).toBe("none");
  });
  it("allowed: an entry kept by the previous release (with its step count) reads back for the same step", () => {
    // Written as that release wrote it: no "sig" (cross-exam round 63).
    const old = (key: string, step: string) => window.sessionStorage.setItem(`elostate-engage-draft:${key}`, JSON.stringify({ ...d({ step }), savedAt: Date.now() }));
    old("e3:0", "email|Intro|3");
    expect(readKeptDraft("e3:0", Date.now(), "email|Intro")?.draft).toBe("A draft");
    old("e4:0", "email|Intro|x");
    expect(readKeptDraft("e4:0", Date.now(), "email|Intro")).toBeNull();
  });
  it("allowed: read back for the same step, and when either side names no step", () => {
    keepDraft("e1:0", d({ step: "email|Intro" }));
    expect(readKeptDraft("e1:0", Date.now(), "email|Intro")?.draft).toBe("A draft");
    expect(readKeptDraft("e1:0")?.draft).toBe("A draft");
    keepDraft("e2:0", d());
    expect(readKeptDraft("e2:0", Date.now(), "email|Intro")?.draft).toBe("A draft");
  });
  it("refused: not read back for another step at the same position", () => {
    keepDraft("e1:0", d({ step: "email|Intro" }));
    expect(readKeptDraft("e1:0", Date.now(), "task|Call them")).toBeNull();
  });
});
