import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { seqNumber } from "../seqNumber";
import { points } from "../revenue/dealBrief";
import { parseCallBrief } from "../callBrief";

// Review round 58: a cite that names no line (null, "", false, true) never lands on line 0 or 1, in every parser of model cites.
describe("seqNumber", () => {
  it("reads whole numbers and digit strings", () => {
    expect(seqNumber(0)).toBe(0);
    expect(seqNumber(7)).toBe(7);
    expect(seqNumber("12")).toBe(12);
    expect(seqNumber(" 3 ")).toBe(3);
  });
  for (const v of [null, undefined, "", " ", false, true, -1, 1.5, "1.5", "x", "C1", {}, [], [0]]) {
    it(`${JSON.stringify(v) ?? "undefined"} is no line`, () => expect(Number.isNaN(seqNumber(v))).toBe(true));
  }
});

const line = (seq: number) => ({ seq, speaker: "customer", text: `t${seq}`, atMs: null });
describe("the parsers drop a cite with no line (round 58)", () => {
  const calls = [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [0, 1, 2].map(line) }];
  for (const seq of [null, "", false, true]) {
    it(`a deal brief point resting only on seq ${JSON.stringify(seq)} is dropped`, () => {
      expect(points([{ text: "p", cites: [{ call: "C1", seq }] }], calls, 5)).toEqual([]);
    });
    it(`a call brief key point with seq ${JSON.stringify(seq)} is dropped`, () => {
      const b = parseCallBrief(JSON.stringify({ key_points: [{ text: "k", seq }] }), [0, 1, 2].map(line), new Date("2026-12-01T10:00:00Z"));
      expect(b.keyPoints).toEqual([]);
    });
  }
  it("a real line 0 still counts", () => {
    expect(points([{ text: "p", cites: [{ call: "C1", seq: 0 }] }], calls, 5)).toHaveLength(1);
  });
  it("no parser of model cites reads its seq with bare Number() (database rows may)", () => {
    const files = ["revenue/playbookDraft.ts", "revenue/aiFields.ts", "revenue/dealBrief.ts", "revenue/playbook.ts", "revenue/researchReport.ts", "callBrief.ts", "followThrough.ts", "briefTemplates.ts"];
    for (const f of files) {
      const src = readFileSync(`src/lib/coach/remote/${f}`, "utf8");
      expect(src, f).toContain("seqNumber");
      expect(src, f).not.toMatch(/(?<![A-Za-z])Number\(\((?:c|x) as \{ seq\?: unknown \}\)\??\.seq\)|(?<![A-Za-z])Number\((?:k|o\?)\.seq\)|\.map\(Number\)/);
    }
  });
});
