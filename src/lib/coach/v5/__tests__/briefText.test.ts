import { describe, it, expect, vi } from "vitest";

/**
 * The call brief reads like a person wrote it (founder 2026-12-24, from the client and the referrer: "too long and
 * AI"). The shape below is the brief the founder sent, rewritten with invented names and figures.
 */
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: async () => ({}) }) }) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));

import { generateCareReply } from "@/lib/claude";
import { briefWords, LONG_BRIEF_WORDS, plainBrief } from "../briefText";
import { runAndStoreSummary, SUMMARY_SYSTEM } from "../salesSummary";

const OLD = "**Overview.** Intro call between Ann (referrer) and Ben (prospect, owner of a gate shop \u2014 two brands).\n**Process.**\n- Inbound call \u2192 intake takes details \u2192 books a call\n- Proposal sent same day -- follow-up by text.";

describe("plainBrief", () => {
  it("drops bold markers, turns bullets and arrows into plain reading, and drops AI dashes", () => {
    const out = plainBrief(OLD);
    expect(out).not.toMatch(/\*\*|\u2014|\u2013|\u2192|--/);
    expect(out).toContain("Overview. Intro call between Ann (referrer) and Ben (prospect, owner of a gate shop, two brands).");
    expect(out).toContain("• Inbound call, then intake takes details, then books a call");
    expect(out).toContain("• Proposal sent same day, follow-up by text.");
  });

  it("leaves plain sentences and normal hyphens alone", () => {
    const plain = "Ben runs a day-to-day install crew in Pasadena. He wants a second rep by March.";
    expect(plainBrief(plain)).toBe(plain);
  });

  it("drops markdown headings", () => {
    expect(plainBrief("## Next steps\nSend the quote.")).toBe("Next steps\nSend the quote.");
  });

  it("counts words, so an old long brief is offered a rewrite and a short one is not", () => {
    expect(briefWords("one two three")).toBe(3);
    expect(briefWords("word ".repeat(LONG_BRIEF_WORDS + 1))).toBeGreaterThan(LONG_BRIEF_WORDS);
    expect(briefWords("   ")).toBe(0);
  });
});

describe("the brief prompt and what is stored", () => {
  it("asks for a short plain note, not a report", () => {
    expect(SUMMARY_SYSTEM).toMatch(/3 to 5 short, plain sentences, under 90 words/);
    expect(SUMMARY_SYSTEM).toMatch(/no headings, no bold, no bullet points/);
    expect(SUMMARY_SYSTEM).not.toMatch(/paragraphs or bullets/);
  });

  it("what the model returns is cleaned before it is stored and shown", async () => {
    (generateCareReply as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ suppressed: false, text: "**Ben** wants a quote \u2014 by Friday." });
    const out = await runAndStoreSummary({ companyId: "co1", actorId: "u1", sessionId: "s1", segments: [{ id: "a", speaker: "agent", text: "hi", seq: 0 }] } as Parameters<typeof runAndStoreSummary>[0]);
    expect(out).toBe("Ben wants a quote, by Friday.");
  });
});
