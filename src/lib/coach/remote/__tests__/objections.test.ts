import { describe, it, expect } from "vitest";
import { objectionPrompt, objectionSummary, parseObjections, MAX_PER_CALL, type Line } from "../objections";

/**
 * The objection tracker (Phase 18, 0421): only a known type on a real customer line with a yes/no is kept; a bad answer
 * is null (recorded as unusable), never "no objections"; the summary counts each call's newest usable read, weakest first.
 */
const lines: Line[] = [
  { seq: 1, speaker: "rep", text: "Hi, it's Rae from Acme Fiber." },
  { seq: 2, speaker: "customer", text: "Honestly it sounds too expensive." },
  { seq: 3, speaker: "rep", text: "It's $10 less than what you pay now." },
  { seq: 4, speaker: "customer", text: "I'd have to ask my husband." },
];

describe("reading the answer", () => {
  it("keeps known types on customer lines with a yes/no; drops the rest; each (type, line) once", () => {
    const text = JSON.stringify({ objections: [
      { type: "price", line: 2, handled: true },
      { type: "price", line: 2, handled: false }, // duplicate
      { type: "not_decision_maker", line: 4, handled: false },
      { type: "price", line: 3, handled: true }, // a rep line
      { type: "budget", line: 2, handled: true }, // unknown type
      { type: "timing", line: 99, handled: true }, // no such line
      { type: "trust", line: 2, handled: "yes" }, // not a boolean
    ] });
    expect(parseObjections(text, lines)).toEqual([
      { category: "price", seq: 2, handled: true },
      { category: "not_decision_maker", seq: 4, handled: false },
    ]);
  });
  it("an unreadable answer is null; an empty list is a real 'none'; a fenced answer reads", () => {
    expect(parseObjections("I could not find any", lines)).toBeNull();
    expect(parseObjections(JSON.stringify({ items: [] }), lines)).toBeNull();
    expect(parseObjections(JSON.stringify({ objections: [] }), lines)).toEqual([]);
    expect(parseObjections("```json\n{\"objections\":[{\"type\":\"price\",\"line\":2,\"handled\":false}]}\n```", lines)).toHaveLength(1);
  });
  it("at most MAX_PER_CALL", () => {
    const many: Line[] = Array.from({ length: 40 }, (_, i) => ({ seq: i, speaker: "customer", text: "no" }));
    const text = JSON.stringify({ objections: many.map((l) => ({ type: "other", line: l.seq, handled: false })) });
    expect(parseObjections(text, many)).toHaveLength(MAX_PER_CALL);
  });
  it("the prompt numbers lines by seq and names the speaker", () => {
    expect(objectionPrompt(lines).split("\n")[1]).toBe("2 CUSTOMER: Honestly it sounds too expensive.");
  });
});

describe("the tracker", () => {
  const started = new Map([["a", "2026-11-20T10:00:00Z"], ["b", "2026-11-22T10:00:00Z"], ["c", "2026-11-21T10:00:00Z"]]);
  it("newest usable read per call; weakest first; examples are the misses, newest call first", () => {
    const reads = [
      { session_id: "a", transcript_version: 1, status: "read" },
      { session_id: "a", transcript_version: 2, status: "read" }, // newer version wins
      { session_id: "b", transcript_version: 1, status: "read" },
      { session_id: "c", transcript_version: 1, status: "unusable" },
    ];
    const o = (session_id: string, v: number, category: string, seq: number, handled: boolean) => ({ session_id, rep_id: "r1", transcript_version: v, category, seq, handled });
    const s = objectionSummary(reads, [
      o("a", 1, "price", 5, false), // old version: ignored
      o("a", 2, "price", 7, true),
      o("b", 1, "price", 3, false),
      o("a", 2, "timing", 9, false),
      o("b", 1, "timing", 2, false),
      o("c", 1, "trust", 1, false), // unusable read: ignored
    ], started);
    expect(s.callsRead).toBe(2);
    expect(s.callsUnusable).toBe(1);
    expect(s.types.map((t) => [t.type, t.raised, t.handled, t.rate])).toEqual([["timing", 2, 0, 0], ["price", 2, 1, 0.5]]);
    expect(s.types[0]!.examples).toEqual([{ sessionId: "b", seq: 2 }, { sessionId: "a", seq: 9 }]);
  });
  it("a duplicate row (a past race) is counted once", () => {
    const o = { session_id: "a", rep_id: "r1", transcript_version: 1, category: "price", seq: 2, handled: false };
    const s = objectionSummary([{ session_id: "a", transcript_version: 1, status: "read" }], [o, o], started);
    expect(s.types[0]!.raised).toBe(1);
  });
});
