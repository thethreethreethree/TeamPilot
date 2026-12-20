import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/summary-scores — the owner's private scores. §A21: an existing After Pitch's
 * scores are reused so a call never shows two sets of numbers. A failed read of that summary is NOT "none yet": it
 * answers 500 and runs no fresh (paid) scoring whose numbers could differ from the ones the rep already saw.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/coach/v5/salesScore", () => ({ generateSalesScores: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(),
  getLatestAfterPitchSummaryAdmin: vi.fn(),
}));

import { createClient } from "@/lib/supabase/server";
import { generateSalesScores } from "@/lib/coach/v5/salesScore";
import { getSession, getSessionTranscript, getLatestAfterPitchSummaryAdmin } from "@/lib/data/salesCoach";
import { POST } from "../summary-scores/route";

const m = (f: unknown) => f as ReturnType<typeof vi.fn>;
const call = () =>
  POST({ headers: { get: () => null } } as unknown as Parameters<typeof POST>[0], { params: Promise.resolve({ id: "s1" }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } });
  m(getSession).mockResolvedValue({ id: "s1", agentId: "u1", sessionKind: "sales_call", context: null });
  m(getSessionTranscript).mockResolvedValue([{ speaker: "rep", text: "Hi" }]);
  m(generateSalesScores).mockResolvedValue({ categories: [{ key: "fresh", score: 3 }], hasSignal: true });
});

describe("POST /summary-scores", () => {
  it("a call started without the rubric (0565) gets no rubric scores and no paid scoring", async () => {
    m(getSession).mockResolvedValue({ id: "s1", agentId: "u1", sessionKind: "sales_call", context: null, rubricScored: false });
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ scores: [], hasSignal: false, rubricOff: true });
    expect(m(generateSalesScores)).not.toHaveBeenCalled();
  });

  it("reuses the After Pitch's scores and runs no fresh scoring", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue({ scores: [{ key: "kept", score: 4 }] });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).scores).toEqual([{ key: "kept", score: 4 }]);
    expect(m(generateSalesScores)).not.toHaveBeenCalled();
  });

  it("with no After Pitch yet, scores the call fresh", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).scores).toEqual([{ key: "fresh", score: 3 }]);
  });

  it("a failed read of the After Pitch answers 500 and runs no fresh scoring", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockRejectedValue(new Error("Failed to load the after-pitch summary: timeout"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(m(generateSalesScores)).not.toHaveBeenCalled();
  });

  it("a manager who can open the call gets no scores", async () => {
    m(getSession).mockResolvedValue({ id: "s1", agentId: "rep2", sessionKind: "sales_call", context: null });
    expect((await call()).status).toBe(403);
    expect(m(getLatestAfterPitchSummaryAdmin)).not.toHaveBeenCalled();
  });
});
