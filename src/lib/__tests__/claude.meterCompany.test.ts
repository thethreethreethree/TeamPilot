import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * AI usage meter (0403; review 2026-11-29): a call that skips the brain gate (no companyId) is still charged to the
 * company it was for (meterCompanyId) — and that never runs the gate. Before this, leaving companyId out to skip the
 * gate also wrote the ledger row with no company, so attribution, Care replies and the grader vanished from the meter.
 */
vi.mock("server-only", () => ({}));
const runBrainCall = vi.fn();
const llmCall = vi.fn(async (_a: unknown) => ({ text: "x", model: "m", provider: "p" }));
vi.mock("@/lib/brain", () => ({ runBrainCall: (a: unknown) => runBrainCall(a) }));
vi.mock("@/lib/llm", () => ({ llmCall: (a: unknown) => llmCall(a) }));

import { classifyTurnSpeaker, generateCareReply } from "../claude";

beforeEach(() => {
  runBrainCall.mockReset();
  llmCall.mockClear();
});
const attribution = () => (llmCall.mock.calls[0]![0] as unknown as { attribution: { companyId: string | null; engine: string } }).attribution;

describe("charging a gate-free call to its company", () => {
  it("meterCompanyId lands on the ledger row; the gate is not run", async () => {
    await classifyTurnSpeaker({ systemPrompt: "s", userMessage: "u", meterCompanyId: "co1" });
    expect(runBrainCall).not.toHaveBeenCalled();
    expect(attribution()).toMatchObject({ companyId: "co1", engine: "classify_turn_speaker" });
  });
  it("without it the row has no company (ELOSTATE's own work, e.g. the public demo)", async () => {
    await generateCareReply({ systemPrompt: "s", userMessage: "u" });
    expect(attribution().companyId).toBeNull();
  });
});
