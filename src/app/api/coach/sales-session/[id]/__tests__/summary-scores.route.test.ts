import { describe, it, expect, vi, beforeEach } from "vitest";
import { summaryScoresRunKey } from "@/lib/coach/v5/paidRunKeys";
// The run claim (sweep 2026-12-26): the real withAiRunClaim over a stand-in once_claims store that holds a key while its run goes.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["claim", c.key]);
    if (claims.held.has(c.key)) return "taken";
    claims.held.add(c.key);
    return "won";
  },
  releaseOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["release", c.key]);
    claims.held.delete(c.key);
  },
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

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
    const body = await res.json();
    expect(body.scores).toEqual([{ key: "kept", score: 4 }]);
    // Cross-exam round 60: said to be stored, so the page does not hold an update for them.
    expect(body.stored).toBe(true);
    expect(m(generateSalesScores)).not.toHaveBeenCalled();
  });

  it("with no After Pitch yet, scores the call fresh", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.scores).toEqual([{ key: "fresh", score: 3 }]);
    expect(body.stored).toBeUndefined(); // saved nowhere (cross-exam round 60)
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

describe("summary-scores run claim (sweep 2026-12-26)", () => {
  it("a second press while the first is scoring is a 409 busy answer, and the scoring is paid for once", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue(null);
    m(getSessionTranscript).mockResolvedValue([{ id: "t1", speaker: "rep", text: "Hi" }]);
    let finish!: () => void;
    m(generateSalesScores).mockImplementationOnce(async () => {
      await new Promise<void>((r) => (finish = r));
      return { categories: [{ key: "fresh", score: 3 }], hasSignal: true };
    });
    const first = call();
    await vi.waitFor(() => expect(m(generateSalesScores)).toHaveBeenCalledTimes(1));
    const second = await call();
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    finish();
    expect((await first).status).toBe(200);
    expect(m(generateSalesScores)).toHaveBeenCalledTimes(1);
    const key = summaryScoresRunKey("s1", ["t1"]);
    expect(claims.calls).toEqual([["claim", key], ["claim", key], ["release", key]]);
  });
  it("reusing the After Pitch's scores takes no claim (nothing is paid for)", async () => {
    m(getLatestAfterPitchSummaryAdmin).mockResolvedValue({ scores: [{ key: "kept", score: 4 }] });
    expect((await call()).status).toBe(200);
    expect(claims.calls).toEqual([]);
  });
});
