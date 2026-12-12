import { describe, it, expect } from "vitest";
import { coerceValue, fieldsPrompt, newFieldId, parseFieldList, parseFields, replayFields, sameValue, valueWord, withoutHiddenAnswers, type AiField, type FieldEvent } from "../aiFields";

/**
 * AI fields (0470; C-AI-09). Pinned: the list check mirrors rss_valid_ai_fields with words; each type's value both
 * ways; the replay keeps a person's value over the AI's, ignores another type and fields off the list, marks a choice
 * no longer on the list; the AI's answer counts only on a cited line that exists, in the field's type.
 */
const F: AiField[] = [
  { id: "budget", name: "Budget", question: "Budget confirmed?", type: "yes_no" },
  { id: "size", name: "Size", question: "Team size?", type: "choice", options: ["Small", "Large"] },
  { id: "pain", name: "Pain", question: "What hurts?", type: "text" },
  { id: "seats", name: "Seats", question: "How many seats?", type: "number" },
  { id: "go", name: "Go-live", question: "When?", type: "date" },
];
const ev = (fieldId: string, fieldType: FieldEvent["fieldType"], action: FieldEvent["action"], value: FieldEvent["value"] = null, cites: FieldEvent["cites"] = null): FieldEvent => ({ fieldId, fieldType, action, value, cites, actorId: "u1", at: "2026-12-13T00:00:00Z" });
const calls = [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [{ seq: 1, speaker: "Customer", text: "We have budget", atMs: 5000 }, { seq: 2, speaker: "Customer", text: "About 40 people", atMs: 9000 }] }];

describe("parseFieldList", () => {
  it("keeps an id, mints one for a new field, and keeps choices in their own spelling", () => {
    const r = parseFieldList([{ id: "budget", name: " Budget ", question: "q", type: "yes_no" }, { name: "Size", question: "q", type: "choice", options: ["Small", " Large "] }], () => "size-abc");
    expect(r).toEqual({ ok: true, fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "size-abc", name: "Size", question: "q", type: "choice", options: ["Small", "Large"] }] });
  });
  it.each([
    [[], /at least one/],
    [Array.from({ length: 11 }, () => ({ name: "a", question: "q", type: "text" })), /at most 10/],
    [[{ name: "", question: "q", type: "text" }], /name/],
    [[{ name: "A", question: "", type: "text" }], /question/],
    [[{ name: "A", question: "q", type: "money" }], /type/],
    [[{ name: "A", question: "q", type: "choice", options: ["one"] }], /2–12 choices/],
    [[{ name: "A", question: "q", type: "choice", options: ["x", "X"] }], /twice/],
    [[{ id: "a", name: "A", question: "q", type: "text" }, { id: "a", name: "B", question: "q", type: "text" }], /share the id/],
    [[{ id: "Bad Id", name: "A", question: "q", type: "text" }], /id/],
  ])("refuses %j", (raw, why) => {
    const r = parseFieldList(raw, (n) => newFieldId(n, () => String(Math.random()).slice(2, 8)));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(why);
  });
  it("newFieldId is a slug of the name with a tail", () => {
    expect(newFieldId("Budget confirmed?", () => "x1")).toBe("budget-confirmed-x1");
    expect(newFieldId("¿¿", () => "x1")).toBe("field-x1");
  });
});

describe("coerceValue", () => {
  it.each([
    [F[0], true, { yes: true }], [F[0], "no", { yes: false }], [F[0], "maybe", null],
    [F[1], "large", { choice: "Large" }], [F[1], "Medium", null],
    [F[2], "  slow  ", { text: "slow" }], [F[2], "", null],
    [F[3], "12,500", { number: 12500 }], [F[3], 40, { number: 40 }], [F[3], "forty", null],
    [F[4], "2027-01-15", { date: "2027-01-15" }], [F[4], "2027-02-31", null],
  ])("%s · %j", (f, raw, want) => expect(coerceValue(f as AiField, raw)).toEqual(want));
  it("null is no value", () => expect(coerceValue(F[0]!, null)).toBeNull());
});

describe("replayFields", () => {
  it("the AI's answer sits beside a person's value, never replacing it", () => {
    const [b] = replayFields([ev("budget", "yes_no", "write", { yes: false }), ev("budget", "yes_no", "ai_suggest", { yes: true }, [{ sessionId: "s1", seq: 1 }])], F);
    expect(b).toMatchObject({ state: "noted", value: { yes: false }, ai: { value: { yes: true } } });
  });
  it("validate needs a person's value; clear empties", () => {
    const v = replayFields([ev("pain", "text", "validate"), ev("pain", "text", "write", { text: "slow" }), ev("pain", "text", "validate")], F)[2]!;
    expect(v.state).toBe("validated");
    expect(replayFields([ev("pain", "text", "write", { text: "slow" }), ev("pain", "text", "clear")], F)[2]).toMatchObject({ state: "empty", value: null, ai: null });
  });
  it("a value of another type, or a field off the list, is ignored", () => {
    const v = replayFields([ev("budget", "text", "write", { text: "yes" }), ev("gone", "text", "write", { text: "x" })], F);
    expect(v[0]!.state).toBe("empty");
    expect(v.map((x) => x.fieldId)).toEqual(F.map((f) => f.id));
  });
  it("a choice no longer on the list is kept and marked", () => {
    const v = replayFields([ev("size", "choice", "write", { choice: "Medium" })], F)[1]!;
    expect(v).toMatchObject({ value: { choice: "Medium" }, offList: true });
    expect(replayFields([ev("size", "choice", "write", { choice: "Small" })], F)[1]!.offList).toBeUndefined();
  });
  it("withoutHiddenAnswers drops an answer citing a hidden call, keeps the person's value", () => {
    const v = replayFields([ev("budget", "yes_no", "write", { yes: true }), ev("budget", "yes_no", "ai_suggest", { yes: true }, [{ sessionId: "hid", seq: 1 }])], F);
    expect(withoutHiddenAnswers(v, new Set(["hid"]))[0]).toMatchObject({ ai: null, value: { yes: true } });
    expect(withoutHiddenAnswers(v, new Set())).toBe(v);
  });
});

describe("parseFields", () => {
  it("an answer counts only in the field's type and on a line that exists", () => {
    const raw = JSON.stringify({ fields: [
      { n: 1, value: true, cites: [{ call: "C1", seq: 1 }] },
      { n: 2, value: "Medium", cites: [{ call: 1, seq: 2 }] },
      { n: 3, value: "Orders get lost", cites: [{ call: 1, seq: 99 }] },
      { n: 4, value: "40", cites: [{ call: 1, seq: 2 }, { call: 1, seq: 2 }] },
      { n: 5, value: null, cites: [] },
    ] });
    expect(parseFields(raw, F, calls)).toEqual([
      { value: { yes: true }, cites: [{ sessionId: "s1", seq: 1, atMs: 5000 }] },
      null,
      null,
      { value: { number: 40 }, cites: [{ sessionId: "s1", seq: 2, atMs: 9000 }] },
      null,
    ]);
  });
  it("an unusable reply is null, not 'nothing found'", () => {
    expect(parseFields("not json", F, calls)).toBeNull();
    expect(parseFields('{"fields": []}', F, calls)).toBeNull();
    expect(parseFields('```json\n{"fields":[{"n":1,"value":false,"cites":[{"call":1,"seq":1}]}]}\n```', F, calls)?.[0]).toEqual({ value: { yes: false }, cites: [{ sessionId: "s1", seq: 1, atMs: 5000 }] });
  });
  it("the prompt names each field's type and choices", () => {
    const p = fieldsPrompt(F, calls, (l) => l.map((x) => `[${x.seq}] ${x.text}`).join("\n"));
    expect(p).toContain("2. Size [choice: Small | Large]: Team size?");
    expect(p).toContain("5. Go-live [date (YYYY-MM-DD)]: When?");
    expect(p).toContain("=== C1 · call on 2026-12-01 ===");
  });
  it("valueWord and sameValue", () => {
    expect([valueWord({ yes: false }), valueWord({ number: 12500 }), valueWord({ choice: "Large" }), valueWord(null)]).toEqual(["No", (12500).toLocaleString(), "Large", ""]);
    expect(sameValue({ yes: true }, { yes: true })).toBe(true);
    expect(sameValue({ yes: true }, { yes: false })).toBe(false);
  });
});
