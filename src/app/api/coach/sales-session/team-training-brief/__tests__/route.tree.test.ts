import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-21: the team brief named every rep in the company to any manager, outside their reporting tree,
 * and a team lead's Rebuild replaced the one company-wide cached brief.
 */
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "m1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "manager", company_id: "c1", sales_coach_role: "manager" }, error: null }) }) }) }),
  })),
}));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: () => true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedResult: vi.fn(async () => ({ data: [{ id: "r1" }, { id: "r2" }, { id: "r3" }], error: null })),
}));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn() }));
vi.mock("@/lib/coach/v5/teamTrainingBrief", () => ({
  generateTeamTrainingBrief: vi.fn(async () => ({ ok: true, brief: {}, dissectCount: 5, repCount: 1, periodLabel: "week" })),
  storeTeamBrief: vi.fn(async () => {}),
  getLatestTeamBrief: vi.fn(async () => ({ result: { ok: true }, generatedAt: "x", periodDays: 7 })),
}));

import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { generateTeamTrainingBrief, storeTeamBrief, getLatestTeamBrief } from "@/lib/coach/v5/teamTrainingBrief";
import { GET, POST } from "../route";

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown = {}) => ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("team training brief and the reporting tree", () => {
  it("a manager of part of the company never gets the company-wide cache, and builds from their own reps only", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1"]);
    const g = await (await GET(req())).json();
    expect(g).toEqual({ cached: null, scoped: true });
    expect(getLatestTeamBrief).not.toHaveBeenCalled();
    await POST(req({ period: "week" }));
    expect(generateTeamTrainingBrief).toHaveBeenCalledWith("c1", 7, { repIds: ["r1"] });
    expect(storeTeamBrief).not.toHaveBeenCalled();
  });

  it("a manager who sees everyone keeps the shared brief, and their Rebuild refreshes it", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(["r1", "r2", "r3"]);
    expect((await (await GET(req())).json()).cached).toBeTruthy();
    await POST(req({ period: "day" }));
    expect(generateTeamTrainingBrief).toHaveBeenCalledWith("c1", 1, {});
    expect(storeTeamBrief).toHaveBeenCalled();
  });

  it("a failed tree check is an error, not the whole company", async () => {
    asMock(treeFilterRepsChecked).mockResolvedValue(null);
    expect((await GET(req())).status).toBe(500);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(req({}))).status).toBe(500);
    expect(generateTeamTrainingBrief).not.toHaveBeenCalled();
  });
});
