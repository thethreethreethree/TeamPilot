import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A call started without the scoring rubric (0565, founder 2026-12-20): the prompt says to coach only from what was
 * said. The company's playbook and product knowledge stay: the playbook is reference, not the rubric.
 */
vi.mock("@/lib/claude", () => ({ debriefCoachV5: vi.fn() }));
vi.mock("@/lib/coach/v5/corpusForPrompt", () => ({
  corpusForPrompt: vi.fn(async (_s: string, _c: string, kind?: string) => ({ content: kind === "product" ? "PRODUCT" : "PLAYBOOK" })),
}));
vi.mock("@/lib/coach/v5/salesReviewPrompt", () => ({
  buildSalesReviewSystemPrompt: (corpus?: string, _mode?: unknown, product?: string | null) => `SYS[${corpus ?? "-"}][${product ?? "-"}]`,
  buildSalesReviewUserMessage: () => "USER",
  NO_RUBRIC_NOTE: "\n\nNO-RUBRIC-NOTE",
}));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));

import { debriefCoachV5 } from "@/lib/claude";
import { generateSalesReview, NO_RUBRIC_NOTE } from "../salesReview";

const asMock = (x: unknown) => x as ReturnType<typeof vi.fn>;
const segments = [{ id: "s0", speaker: "agent", text: "x", seq: 0 }];
const review = JSON.stringify({ strengths: [{ point: "warm open", example: "you asked about their week" }], growthAreas: [], closing: "ok" });

beforeEach(() => {
  vi.clearAllMocks();
  asMock(debriefCoachV5).mockResolvedValue({ suppressed: false, text: review });
});

const promptOf = () => (asMock(debriefCoachV5).mock.calls[0]![0] as { systemPrompt: string }).systemPrompt;

describe("generateSalesReview — rubric or not", () => {
  it("an ordinary call uses the company's methodology and no no-rubric note", async () => {
    await generateSalesReview({ companyId: "co1", segments } as never);
    expect(promptOf()).toContain("SYS[PLAYBOOK][PRODUCT]");
    expect(promptOf()).not.toContain("NOT JUDGED AGAINST A SCORING RUBRIC");
  });
  it("a no-rubric call keeps the playbook and product and is told to coach from what was said", async () => {
    const out = await generateSalesReview({ companyId: "co1", segments, rubric: false } as never);
    expect(out.hasSignal).toBe(true);
    expect(promptOf()).toContain("SYS[PLAYBOOK][PRODUCT]");
    expect(promptOf()).toContain(NO_RUBRIC_NOTE);
  });
});
