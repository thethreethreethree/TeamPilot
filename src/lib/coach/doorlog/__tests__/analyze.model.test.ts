import { describe, it, expect, vi } from "vitest";

/**
 * analyzePitch passes on the model that wrote the analysis (2026-10-03). Before, the name was dropped here and
 * the worker stored the literal "brain", so none of the 100 production analyses can be traced to a model.
 */
vi.mock("@/lib/brain", () => ({
  runBrainCall: vi.fn(async () => ({
    suppressed: false,
    model: "deepseek-v4-flash",
    provider: "deepseek",
    text: JSON.stringify({
      summary: "They opened well and asked for the sale.",
      strengths: ["clear opener"],
      improvements: ["ask one more question"],
      scores: { objection: 60, talk_listen: 70, questions: 50, tone: 80, close: 65 },
      moments: { first_question: 2, pitch_start: 3, objections: [4, 99], close_attempts: [5] },
    }),
  })),
}));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));

import { runBrainCall } from "@/lib/brain";
import { analyzePitch } from "../analyze";

describe("analyzePitch", () => {
  it("returns the analysis with the model that wrote it", async () => {
    const a = await analyzePitch({ companyId: "co1", transcript: "hi", outcome: "sold", durationMs: 5000, lines: [] });
    expect(a?.model).toBe("deepseek-v4-flash");
    expect(a?.summary).toMatch(/opened well/);
  });

  it("RSS Phase 25: numbers the lines for the read and returns its moments, dropping a line that doesn't exist", async () => {
    const lines = ["Hi.", "Do you have internet?", "We have fiber.", "Too pricey.", "Can I sign you up?"];
    const a = await analyzePitch({ companyId: "co1", transcript: lines.join(" "), outcome: "sold", durationMs: 5000, lines });
    const sent = vi.mocked(runBrainCall).mock.calls.at(-1)?.[0].messages[0]?.content as string;
    expect(sent).toContain("1. Hi.\n2. Do you have internet?");
    expect(a?.moments).toEqual({ firstQuestion: 1, pitchStart: 2, objections: [3], closeAttempts: [4], repSpeaker: null });
  });
});
