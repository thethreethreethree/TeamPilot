import { describe, it, expect } from "vitest";
import { countLine, draftMessage, parseDraft, sampleLine, tooFewSentence, type DraftCall } from "../playbookDraft";
import { parseElements } from "../playbook";

/** Gong C-PLAT-04 (2026-12-26): the draft's parse keeps only valid playbook elements and real lines; its words count, never judge. */
const call = (sessionId: string, outcome: "won" | "lost", dealId: string): DraftCall => ({
  sessionId,
  dealId,
  outcome,
  startedAt: "2026-12-01T10:00:00Z",
  day: "2026-12-01",
  lines: [1, 2].map((seq) => ({ seq, speaker: "customer", text: `t${seq}`, atMs: null })),
});
const calls = [call("a", "won", "d1"), call("b", "won", "d1"), call("c", "won", "d2"), call("z", "lost", "d9")];
const el = (o: Record<string, unknown>) => ({ letter: "M", name: "Metrics", question: "What result?", established: "e", cites: [{ call: "C1", seq: 1 }], ...o });

describe("parseDraft", () => {
  it("counts deals, not calls: two cited calls on one won deal count once", () => {
    const d = parseDraft(JSON.stringify({ elements: [el({ cites: [{ call: "C1", seq: 1 }, { call: "C2", seq: 2 }, { call: "C3", seq: 1 }, { call: "C4", seq: 1 }] })] }), calls)!;
    expect(d.elements[0]).toMatchObject({ won: 2, lost: 1 });
    expect(d.elements[0]!.cites).toHaveLength(3);
  });
  it("makes every element valid for parseElements: a long name or question is cut at a word, a bad label is taken from the name", () => {
    const d = parseDraft(JSON.stringify({ elements: [el({ letter: "!!", name: "Decision process and the people who sign it off", question: `${"why ".repeat(60)}?` })] }), calls)!;
    const e = d.elements[0]!;
    expect(e.letter).toBe("D");
    expect(e.name.length).toBeLessThanOrEqual(40);
    expect(e.name.endsWith(" ")).toBe(false);
    expect(e.question.length).toBeLessThanOrEqual(200);
    expect(parseElements(d.elements).ok).toBe(true);
  });
  it("keeps at most 10 elements and 5 patterns", () => {
    const d = parseDraft(JSON.stringify({ elements: Array.from({ length: 14 }, () => el({})), failures: Array.from({ length: 8 }, () => ({ text: "p", cites: [{ call: "C4", seq: 1 }] })) }), calls)!;
    expect(d.elements).toHaveLength(10);
    expect(d.failures).toHaveLength(5);
  });
  it("an element with no name, or a reply with no element, is no draft", () => {
    expect(parseDraft(JSON.stringify({ elements: [el({ name: "" })] }), calls)).toBeNull();
    expect(parseDraft(JSON.stringify({ failures: [] }), calls)).toBeNull();
    expect(parseDraft("{", calls)).toBeNull();
  });
});

describe("the words", () => {
  it("say what was read and heard, with counts, and never that something wins deals", () => {
    expect(sampleLine({ won: 12, lost: 8, calls: 20 })).toBe("Read 12 won and 8 lost deals, 20 calls");
    expect(countLine(4, 1, { won: 12, lost: 8 })).toBe("Heard on calls of 4 of 12 won deals and 1 of 8 lost deals read.");
    const refusal = tooFewSentence({ won: 1, lost: 0, calls: 1 });
    expect(refusal).toContain("there is 1 won deal");
    expect(refusal).toContain("0 lost deals");
    for (const s of [sampleLine({ won: 5, lost: 2, calls: 7 }), countLine(1, 1, { won: 5, lost: 2 }), refusal]) {
      expect(s).not.toMatch(/\bwins?\b|causes?|leads? to|—/i);
    }
  });
  it("marks each call won or lost for the model, numbered in the order given", () => {
    const m = draftMessage(calls, (ls) => ls.map((l) => `[${l.seq}] ${l.text}`).join("\n"));
    expect(m).toContain("=== C1 · call on 2026-12-01 · won deal ===");
    expect(m).toContain("=== C4 · call on 2026-12-01 · lost deal ===");
  });
});
