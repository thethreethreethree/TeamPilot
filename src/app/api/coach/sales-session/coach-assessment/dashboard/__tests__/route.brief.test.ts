import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/coach-assessment/dashboard — the brief is best-effort, but a failed brief read is said
 * (briefFailed), never left to read as "no brief yet", whose empty state sends a manager to rebuild a brief that exists.
 */
const st = vi.hoisted(() => ({ brief: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "m1", companyId: "co1" }))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterReps: vi.fn(async (_r: unknown, ids: string[]) => ids), treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids) }));
vi.mock("@/lib/coach/v5/teamTrainingBrief", () => ({ getLatestTeamBrief: st.brief }));
vi.mock("@/lib/coach/assessment/readTeamAssessment", () => ({ readTeamAssessment: vi.fn(async () => ({ period: { from: null, to: "x" }, reps: [], priorities: [] })) }));
vi.mock("@/lib/coach/assessment/reviewFlags", () => ({ readReviewFlags: vi.fn(async () => ({ flags: [], total: 0 })) }));
vi.mock("@/lib/supabase/admin", () => {
  const q = { select: () => q, eq: () => q, order: () => q, range: () => q, then: (r: (v: unknown) => unknown) => r({ data: [{ id: "r1", full_name: "Dana" }], error: null }) };
  return { createAdminClient: () => ({ from: () => q, rpc: async () => ({ data: 0, error: null }) }) };
});

import { GET } from "../route";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { readTeamAssessment } from "@/lib/coach/assessment/readTeamAssessment";

const call = () =>
  GET({ nextUrl: new URL("https://x/api?period=week"), headers: { get: () => null } } as unknown as Parameters<typeof GET>[0]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("coach-assessment dashboard — the brief", () => {
  it("a failed brief read still answers the board and says the brief failed", async () => {
    st.brief.mockRejectedValue(new Error("[teamTrainingBrief] cached brief read failed: timeout"));
    const res = await call();
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.briefFailed).toBe(true);
    expect(d.briefGeneratedAt).toBeNull();
  });
  it("no brief yet is not a failure", async () => {
    st.brief.mockResolvedValue(null);
    const d = await (await call()).json();
    expect(d.briefFailed).toBe(false);
  });
  it("a failed tree check is a 503, not a board with no reps (review 2026-12-14)", async () => {
    st.brief.mockResolvedValue(null);
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce(null);
    expect((await call()).status).toBe(503);
  });
  it("a lead whose tree narrows the roster gets their reps only in the totals too; otherwise every rep (C9, 2026-12-24)", async () => {
    st.brief.mockResolvedValue(null);
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce([]);
    await call();
    expect(vi.mocked(readTeamAssessment).mock.calls[0]?.[0]).toMatchObject({ repIds: [] });
    vi.mocked(readTeamAssessment).mockClear();
    await call();
    expect(vi.mocked(readTeamAssessment).mock.calls[0]?.[0]).not.toHaveProperty("repIds");
  });
});
