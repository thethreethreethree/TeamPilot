import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * generateSalesMoments — the floor changed by the no-minimum-length build (MIN_SEGMENTS 4 → 1).
 *
 * NOTE on why this is needed: afterPitch.generate.test.ts MOCKS generateSalesMoments to test the
 * orchestrator's composition — so it does NOT exercise this floor. The moments engine's own test covers the
 * prompt/parse. So the floor I lowered had no direct guard. This locks it: a short call (below the old floor
 * of 4) reaches the LLM; only a 0-segment transcript short-circuits before it; suppressed / error → EMPTY.
 */
vi.mock("@/lib/claude", () => ({ dissectCoachV5: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getCurrentSalesCorpus: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/salesMomentsPrompt", () => ({
  buildSalesMomentsSystemPrompt: () => "SYS",
  buildSalesMomentsUserMessage: () => "USER",
}));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));

import { dissectCoachV5 } from "@/lib/claude";
import { generateSalesMoments } from "../salesMoments";

const asMock = (x: unknown) => x as ReturnType<typeof vi.fn>;
const seg = (speaker: "agent" | "customer", i: number) => ({ id: `s${i}`, speaker, text: `line ${i}`, seq: i });
const gen = (segments: ReturnType<typeof seg>[]) =>
  generateSalesMoments({ companyId: "co1", segments } as Parameters<typeof generateSalesMoments>[0]);

beforeEach(() => vi.clearAllMocks());

describe("generateSalesMoments — no minimum length (floor = genuine-empty only)", () => {
  it("ZERO segments → EMPTY, WITHOUT calling the LLM", async () => {
    const out = await gen([]);
    expect(out.hasSignal).toBe(false);
    expect(dissectCoachV5).not.toHaveBeenCalled();
  });

  it("a SHORT call (1 segment, below the old floor of 4) → the LLM IS called", async () => {
    asMock(dissectCoachV5).mockResolvedValue({ suppressed: false, text: "{}" });
    await gen([seg("agent", 0)]);
    expect(dissectCoachV5).toHaveBeenCalledTimes(1);
  });

  it("a suppressed response → EMPTY", async () => {
    asMock(dissectCoachV5).mockResolvedValue({ suppressed: true, text: "" });
    expect((await gen([seg("agent", 0), seg("customer", 1)])).hasSignal).toBe(false);
  });

  it("never throws — an LLM error degrades to EMPTY", async () => {
    asMock(dissectCoachV5).mockRejectedValue(new Error("provider down"));
    expect((await gen([seg("agent", 0), seg("customer", 1)])).hasSignal).toBe(false);
  });
});

describe("generateSalesMoments — a failed engine is logged (2026-12-15)", () => {
  it("still degrades to EMPTY, and says why", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    asMock(dissectCoachV5).mockRejectedValue(new Error("provider down"));
    const out = await gen([seg("agent", 1), seg("customer", 2)]);
    expect(out.moments).toEqual([]);
    expect(err).toHaveBeenCalledWith(expect.stringContaining("[sales_moments] engine failed: provider down"));
  });
});

describe("generateSalesMoments — a call started without the rubric (0565)", () => {
  it("is told not to grade against pitch stages; a scored call is not", async () => {
    const { NO_RUBRIC_NOTE } = await import("../salesReviewPrompt");
    asMock(dissectCoachV5).mockResolvedValue({ suppressed: false, text: "{}" });
    await generateSalesMoments({ companyId: "co1", segments: [seg("agent", 0)], rubric: false } as Parameters<typeof generateSalesMoments>[0]);
    await gen([seg("agent", 0)]);
    expect(asMock(dissectCoachV5).mock.calls[0]![0].systemPrompt).toContain(NO_RUBRIC_NOTE);
    expect(asMock(dissectCoachV5).mock.calls[1]![0].systemPrompt).not.toContain(NO_RUBRIC_NOTE);
  });
});
