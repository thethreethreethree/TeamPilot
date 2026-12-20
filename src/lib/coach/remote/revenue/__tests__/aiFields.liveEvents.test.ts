import { describe, it, expect } from "vitest";
import { liveEvents, replayFields, type AiField, type FieldEvent } from "../aiFields";

/**
 * 0566 (review 2026-12-20): the board reads only the events deal_ai_field_values_live keeps. Replaying those must give
 * what replaying the whole history gives, for any history: value, AI answer, validator and state (the timestamp is not
 * on the board and may differ).
 */
const FIELDS: AiField[] = [
  { id: "budget", name: "Budget", question: "What budget did they name?", type: "text" },
  { id: "decided", name: "Decided", question: "Have they decided?", type: "yes_no" },
];
const ACTIONS = ["ai_suggest", "write", "validate", "clear"] as const;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
function history(seed: number): FieldEvent[] {
  const r = rng(seed);
  const n = Math.floor(r() * 18);
  return Array.from({ length: n }, (_, i) => {
    const action = ACTIONS[Math.floor(r() * 4)]!;
    const field = FIELDS[Math.floor(r() * 2)]!;
    // A type change now and then: an event of another type than the field has now is ignored by the replay.
    const fieldType = r() < 0.15 ? "number" : field.type;
    const value = action === "write" || action === "ai_suggest" ? (fieldType === "yes_no" ? { yes: r() < 0.5 } : fieldType === "number" ? { number: i } : { text: `v${i}` }) : null;
    return { fieldId: field.id, fieldType, action, value, cites: action === "ai_suggest" ? [] : null, actorId: `u${Math.floor(r() * 3)}`, at: `2026-12-01T00:00:${String(i).padStart(2, "0")}Z` } as FieldEvent;
  });
}
const strip = (views: ReturnType<typeof replayFields>) => views.map(({ at: _at, ...v }) => v);

describe("liveEvents — the board's short history replays like the whole one", () => {
  it("matches the full replay on 3,000 random histories", () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const all = history(seed);
      expect(strip(replayFields(liveEvents(all), FIELDS)), `seed ${seed}`).toEqual(strip(replayFields(all, FIELDS)));
    }
  });
  it("keeps at most three events per field and type, however long the history", () => {
    const long: FieldEvent[] = [];
    for (let i = 0; i < 500; i++) long.push(...history(i + 7));
    const kept = liveEvents(long);
    const per = new Map<string, number>();
    for (const e of kept) per.set(`${e.fieldId}/${e.fieldType}`, (per.get(`${e.fieldId}/${e.fieldType}`) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(3);
  });
  it("only what follows the last clear is kept, and a validate needs the write it follows", () => {
    const e = (action: FieldEvent["action"], v: FieldEvent["value"] = null) => ({ fieldId: "budget", fieldType: "text", action, value: v, cites: action === "ai_suggest" ? [] : null, actorId: "u1", at: "t" }) as FieldEvent;
    const seq = [e("write", { text: "a" } as FieldEvent["value"]), e("clear"), e("clear"), e("ai_suggest", { text: "b" } as FieldEvent["value"]), e("validate")];
    expect(liveEvents(seq).map((x) => x.action)).toEqual(["ai_suggest"]);
  });
});
