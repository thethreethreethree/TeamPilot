import { describe, it, expect, vi, beforeEach } from "vitest";

/** answerSections (C-AI-04): the one AI step a saved template run and a preview share. Writes nothing; passes the verdict on. */
const st = vi.hoisted(() => ({ reply: { text: "", suppressed: false } as { text: string; suppressed?: boolean }, prompts: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ customBriefCoach: vi.fn(async (a: unknown) => (st.prompts.push(a), st.reply)) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
import { answerSections, loadTrackerHits, withTrackerAnswers } from "../briefTemplatesRun";
import { NOT_DISCUSSED, NOT_HEARD } from "../briefTemplates";

const LINES = [{ seq: 1, speaker: "customer", text: "We have 20k.", atMs: 500 }, { seq: 2, speaker: "rep", text: "Great.", atMs: 1500 }];
const SECTIONS = [{ question: "Budget?", instructions: "" }, { question: "Timeline?", instructions: "Give a date" }];
beforeEach(() => {
  st.prompts = [];
});

describe("answerSections", () => {
  it("answers each question from cited lines, with each line's time; an uncited answer is not discussed", async () => {
    st.reply = { text: JSON.stringify({ answers: [{ n: 1, answer: "20k.", seq: [1] }, { n: 2, answer: "Soon.", seq: [] }] }) };
    const a = await answerSections("co1", "s1", SECTIONS, LINES);
    expect(a).toEqual([{ question: "Budget?", answer: "20k.", seqs: [1], atMs: [500] }, { question: "Timeline?", answer: NOT_DISCUSSED, seqs: [], atMs: [] }]);
    const p = st.prompts[0] as { companyId: string; sessionId: string; userMessage: string };
    expect(p).toMatchObject({ companyId: "co1", sessionId: "s1" });
    expect(p.userMessage).toMatch(/2\. Timeline\?\n   Instructions: Give a date/);
  });
  it("suppressed is passed on; an empty or unusable reply is null", async () => {
    st.reply = { text: "", suppressed: true };
    expect(await answerSections("co1", "s1", SECTIONS, LINES)).toBe("suppressed");
    st.reply = { text: "  " };
    expect(await answerSections("co1", "s1", SECTIONS, LINES)).toBeNull();
    st.reply = { text: "not json" };
    expect(await answerSections("co1", "s1", SECTIONS, LINES)).toBeNull();
  });
});

describe("tracker sections in a run (C-AI-03)", () => {
  const MIXED = [{ question: "Pricing?", instructions: "", trackerId: "t1" }, { question: "Budget?", instructions: "" }];
  it("only questions without a tracker go to the AI, numbered from 1; the tracker answer comes from its hits", async () => {
    st.reply = { text: JSON.stringify({ answers: [{ n: 1, answer: "20k.", seq: [1] }] }) };
    const a = await answerSections("co1", "s1", MIXED, LINES, new Map([["t1", [{ seq: 2, matched: "price" }]]]));
    expect(a).toEqual([
      { question: "Pricing?", answer: "Heard on 1 line: “price”.", seqs: [2], atMs: [1500] },
      { question: "Budget?", answer: "20k.", seqs: [1], atMs: [500] },
    ]);
    const p = st.prompts[0] as { userMessage: string };
    expect(p.userMessage).toMatch(/1\. Budget\?/);
    expect(p.userMessage).not.toMatch(/Pricing/);
  });
  it("a template of tracker sections alone calls no AI, so a suppressed coach doesn't hide it", async () => {
    st.reply = { text: "", suppressed: true };
    const a = await answerSections("co1", "s1", [MIXED[0]!], LINES);
    expect(a).toEqual([{ question: "Pricing?", answer: NOT_HEARD, seqs: [] }]);
    expect(st.prompts).toEqual([]);
  });
  it("a stored run's tracker answers are replaced with fresh hits; the AI answers stay", () => {
    const stored = [{ question: "Pricing?", answer: NOT_HEARD, seqs: [] }, { question: "Budget?", answer: "20k.", seqs: [1] }];
    const out = withTrackerAnswers(stored, MIXED, new Map([["t1", [{ seq: 1, matched: "price" }]]]), LINES);
    expect(out[0]).toMatchObject({ answer: "Heard on 1 line: “price”.", seqs: [1] });
    expect(out[1]).toBe(stored[1]);
  });
});

describe("loadTrackerHits (review 2026-12-20)", () => {
  // 1,200 hits of a common-phrase tracker early in the call, then one hit of a second tracker late.
  const rows = [...Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, tracker_id: "tA", seq: i + 1, matched: "price" })), { id: 5000, tracker_id: "tB", seq: 1300, matched: "contract" }];
  const db = (err: { message: string } | null = null) => ({
    from: () => {
      let win: [number, number] = [0, 1000];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) b[m] = () => b;
      b.limit = (n: number) => ((win = [0, Math.min(n, 1000)]), b);
      b.range = (a: number, z: number) => ((win = [a, Math.min(z + 1, a + 1000)]), b);
      b.then = (r: (v: unknown) => unknown) => r(err ? { data: null, error: err } : { data: rows.slice(...win), error: null });
      return b;
    },
  });
  it("reads every hit, so a tracker heard late in a long call is not 'not heard'", async () => {
    const hits = await loadTrackerHits(db() as never, "s1", 1, ["tA", "tB"]);
    expect(hits!.get("tA")!.length).toBe(1200);
    expect(hits!.get("tB")).toEqual([{ seq: 1300, matched: "contract" }]);
  });
  it("a failed read is null, never 'not heard'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadTrackerHits(db({ message: "boom" }) as never, "s1", 1, ["tA"])).toBeNull();
  });
});
