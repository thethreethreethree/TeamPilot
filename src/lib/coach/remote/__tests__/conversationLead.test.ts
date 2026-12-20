import { describe, it, expect } from "vitest";
import { conversationLead, leadWords } from "../conversationLead";
import type { Segment } from "../stats";

/** Who led the conversation (C-CI-110). Pinned: two of three signals decide; ties count for nobody; too little is null. */
let t = 0;
const seg = (speaker: Segment["speaker"], text: string, ms = 5000): Segment => {
  const s = { speaker, text, startMs: t, endMs: t + ms };
  t += ms + 500;
  return s;
};

describe("leadWords turn length (supervisor 2026-12-21)", () => {
  const words = (ms: number) => leadWords({ lead: "rep", repQuestions: 1, customerQuestions: 0, repShare: 0.6, repLongestMs: ms, customerLongestMs: 0 });
  it("rounds the whole turn before splitting it, so seconds never read 60", () => {
    expect(words(119_600)).toContain("(2 min 0 s)");
    expect(words(59_600)).toContain("(1 min 0 s)");
    expect(words(125_400)).toContain("(2 min 5 s)");
    expect(words(42_000)).toContain("(42 s)");
  });
});

describe("conversationLead", () => {
  it("the side that asks more and talks more led", () => {
    t = 0;
    const l = conversationLead([seg("rep", "What are you using today?"), seg("customer", "A spreadsheet."), seg("rep", "How many reps use it?"), seg("customer", "About ten.", 3000), seg("rep", "Why change now?", 9000), seg("customer", "Growth.", 2000)]);
    expect(l?.lead).toBe("rep");
    expect(l).toMatchObject({ repQuestions: 3, customerQuestions: 0 });
    expect(leadWords(l!)).toMatch(/^The rep led this conversation: the rep asked 3 of 3 questions, the rep spoke \d+% of the time, and the longest turn was the rep's/);
  });
  it("a customer who asks the questions and holds the floor led", () => {
    t = 0;
    const l = conversationLead([seg("customer", "What does it cost?"), seg("rep", "It depends.", 2000), seg("customer", "Can you integrate with our CRM?", 20000), seg("rep", "Yes.", 1000), seg("customer", "When could we start?"), seg("rep", "Next month.", 1000)]);
    expect(l?.lead).toBe("customer");
  });
  it("one signal each and a tie is shared; too few lines or one side silent is null", () => {
    t = 0;
    // Questions tie (1 each), the rep talks more, the customer holds the longest turn.
    const shared = conversationLead([seg("rep", "Who decides?", 1000), seg("customer", "Who else is on your side?", 15000), seg("rep", "Our team.", 6000), seg("customer", "Fine.", 1000), seg("rep", "Thanks.", 6000), seg("customer", "Bye.", 1000), seg("rep", "Bye now.", 6000)]);
    expect(shared?.lead).toBe("shared");
    t = 0;
    expect(conversationLead([seg("rep", "Hi"), seg("customer", "Hi")])).toBeNull();
    t = 0;
    expect(conversationLead(Array.from({ length: 8 }, () => seg("rep", "Talking.")))).toBeNull();
  });
});
