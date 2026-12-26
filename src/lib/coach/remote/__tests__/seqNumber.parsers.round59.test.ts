import { describe, it, expect } from "vitest";
import { reportPoints } from "../revenue/researchReport";
import { parseFields, type AiField } from "../revenue/aiFields";
import { parseAnswers } from "../briefTemplates";
import { parseFollowThrough } from "../followThrough";
import { points } from "../revenue/dealBrief";

// Review round 59: every parser of model output drops a line, item or call number that is not a plain whole number,
// tested by behavior (the round 58 source check missed `+x` and `(s) => Number(s)` spellings).
const line = (seq: number, text = `t${seq}`) => ({ seq, speaker: "customer", text, atMs: null });
const calls = [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [0, 1, 2].map((s) => line(s)) }];
const field: AiField = { id: "budget", name: "Budget", question: "What budget?", type: "text" };
const when = new Date("2026-12-01T10:00:00Z");

describe("a cite with no line is dropped (round 59)", () => {
  for (const seq of [null, "", false, true]) {
    const s = JSON.stringify(seq);
    it(`research report: a point resting only on seq ${s} is dropped`, () => {
      expect(reportPoints([{ text: "p", cites: [{ call: "C1", seq }] }], calls, [], 5)).toEqual([]);
    });
    it(`AI fields: an answer resting only on seq ${s} is not stored`, () => {
      const a = parseFields(JSON.stringify({ fields: [{ n: 1, value: "10k", cites: [{ call: "C1", seq }] }] }), [field], calls);
      expect(a?.[0] ?? null).toBeNull();
    });
    it(`brief templates: seq ${s} is not a cited line`, () => {
      const a = parseAnswers(JSON.stringify({ answers: [{ n: 1, answer: "a", seq: [seq] }] }), [{ question: "q", instructions: "" }], [0, 1, 2].map((x) => line(x)));
      expect(a?.[0]?.seqs ?? []).toEqual([]);
    });
    it(`follow-through: an outcome on seq ${s} is not suggested`, () => {
      const r = parseFollowThrough(JSON.stringify({ outcome: { value: "sold", why: "w", seq }, callbacks: [] }), [0, 1, 2].map((x) => line(x)), when);
      expect(r.suggestedOutcome).toBeNull();
    });
    it(`follow-through: a callback on seq ${s} is dropped`, () => {
      const r = parseFollowThrough(JSON.stringify({ callbacks: [{ what: "call back", due: null, quote: "t", seq }] }), [0, 1, 2].map((x) => line(x)), when);
      expect(r.callbacks).toEqual([]);
    });
  }
  it("AI fields: an answer numbered true is not field 1's", () => {
    const a = parseFields(JSON.stringify({ fields: [{ n: true, value: "10k", cites: [{ call: "C1", seq: 1 }] }] }), [field], calls);
    expect(a?.[0] ?? null).toBeNull();
  });
  it("brief templates: an answer numbered true is not section 1's", () => {
    const a = parseAnswers(JSON.stringify({ answers: [{ n: true, answer: "a", seq: [1] }] }), [{ question: "q", instructions: "" }], [0, 1, 2].map((x) => line(x)));
    expect(a?.[0]?.answer ?? "").not.toBe("a");
  });
  for (const call of ["C0x1", "C1e0", "0x1", " "]) {
    it(`a call numbered ${JSON.stringify(call)} is no call`, () => {
      expect(points([{ text: "p", cites: [{ call, seq: 1 }] }], calls, 5)).toEqual([]);
      expect(reportPoints([{ text: "p", cites: [{ call, seq: 1 }] }], calls, [], 5)).toEqual([]);
    });
  }
  it("a record numbered R0x1 is no record line", () => {
    expect(reportPoints([{ text: "p", cites: [{ record: "R0x1" }] }], calls, ["stage: proposal"], 5)).toEqual([]);
  });
  it("real numbers still count", () => {
    expect(points([{ text: "p", cites: [{ call: "C1", seq: 0 }] }], calls, 5)).toHaveLength(1);
    expect(reportPoints([{ text: "p", cites: [{ record: "R1" }] }], calls, ["stage: proposal"], 5)).toHaveLength(1);
    expect(parseFields(JSON.stringify({ fields: [{ n: "1", value: "10k", cites: [{ call: "C1", seq: "2" }] }] }), [field], calls)?.[0]).not.toBeNull();
  });
});
