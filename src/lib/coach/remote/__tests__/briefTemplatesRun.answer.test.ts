import { describe, it, expect, vi, beforeEach } from "vitest";

/** answerSections (C-AI-04): the one AI step a saved template run and a preview share. Writes nothing; passes the verdict on. */
const st = vi.hoisted(() => ({ reply: { text: "", suppressed: false } as { text: string; suppressed?: boolean }, prompts: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ customBriefCoach: vi.fn(async (a: unknown) => (st.prompts.push(a), st.reply)) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
import { answerSections } from "../briefTemplatesRun";
import { NOT_DISCUSSED } from "../briefTemplates";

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
