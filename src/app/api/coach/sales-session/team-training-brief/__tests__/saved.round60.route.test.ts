import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 60: Build says saved: false when the brief it returns is kept nowhere (a reporting tree's brief, never
 * cached, or a company-wide one whose caching failed), so the panel can mark it while shown. A cached one says nothing.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: async (_c: unknown, fn: () => Promise<Response>) => fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "m1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: "admin", company_id: "co-A", sales_coach_role: "manager" }, error: null }) }) }) }),
  })),
}));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: () => true }));
vi.mock("@/lib/supabase/paginate", () => ({ fetchAllPagedResult: async () => ({ data: [{ id: "r1" }, { id: "r2" }], error: null }) }));
const tree = vi.hoisted(() => ({ allowed: ["r1", "r2"] as string[] }));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: async () => tree.allowed }));
vi.mock("@/lib/coach/v5/teamTrainingBrief", () => ({ generateTeamTrainingBrief: vi.fn(), storeTeamBrief: vi.fn(), getLatestTeamBrief: vi.fn() }));

import { POST } from "../route";
import { generateTeamTrainingBrief, storeTeamBrief } from "@/lib/coach/v5/teamTrainingBrief";

const OK = { ok: true, brief: { themes: [], drill: { title: "", steps: [] }, repFocus: [] }, dissectCount: 4, repCount: 2, periodLabel: "the last 7 days" };
const req = () => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ period: "week" }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  tree.allowed = ["r1", "r2"];
  vi.mocked(generateTeamTrainingBrief).mockResolvedValue(OK as never);
});

describe("team training brief Build says whether the brief was saved (cross-exam round 60)", () => {
  it("a company-wide brief that was cached says nothing extra", async () => {
    vi.mocked(storeTeamBrief).mockResolvedValue(true);
    const body = await (await POST(req())).json();
    expect(body).toEqual(OK);
    expect(storeTeamBrief).toHaveBeenCalledTimes(1);
  });

  it("a company-wide brief whose caching failed says saved: false", async () => {
    vi.mocked(storeTeamBrief).mockResolvedValue(false);
    expect(await (await POST(req())).json()).toEqual({ ...OK, saved: false });
  });

  it("a reporting tree's brief is never cached and says saved: false", async () => {
    tree.allowed = ["r1"];
    expect(await (await POST(req())).json()).toEqual({ ...OK, saved: false });
    expect(storeTeamBrief).not.toHaveBeenCalled();
  });

  it("an answer that is not a brief carries no saved flag", async () => {
    const none = { ok: false, reason: "insufficient", dissectCount: 0, periodLabel: "the last 7 days" };
    vi.mocked(generateTeamTrainingBrief).mockResolvedValue(none as never);
    expect(await (await POST(req())).json()).toEqual(none);
  });
});
