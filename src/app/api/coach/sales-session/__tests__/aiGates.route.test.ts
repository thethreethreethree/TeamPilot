import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Four paid sales-coach generations (review 2026-12-17): call prep, prep questions, the team training brief and the
 * missing-review backfill. None may reach the model for a signed-out caller, a caller with no company, a session
 * the caller cannot read, or (for the two team-wide ones) a non-manager.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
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
let user: { id: string } | null = { id: "u1" };
let profile: Record<string, unknown> | null = { role: "agent", company_id: "co-A", sales_coach_role: null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
  })),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/v5/salesPrep", () => ({ generatePrep: vi.fn() }));
vi.mock("@/lib/coach/v5/salesPrepQA", () => ({ answerPrepQuestion: vi.fn() }));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: vi.fn() }));
vi.mock("@/lib/coach/v5/teamTrainingBrief", () => ({ generateTeamTrainingBrief: vi.fn(), storeTeamBrief: vi.fn(), getLatestTeamBrief: vi.fn() }));
vi.mock("@/lib/coach/v5/dissectBackfill", () => ({ runDissectBackfill: vi.fn() }));

import { POST as prep } from "@/app/api/coach/sales-session/[id]/prep/route";
import { POST as prepQa } from "@/app/api/coach/sales-session/[id]/prep-qa/route";
import { POST as brief } from "@/app/api/coach/sales-session/team-training-brief/route";
import { POST as backfill } from "@/app/api/coach/sales-session/backfill-dissects/route";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { getSession } from "@/lib/data/salesCoach";
import { generatePrep } from "@/lib/coach/v5/salesPrep";
import { answerPrepQuestion } from "@/lib/coach/v5/salesPrepQA";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { generateTeamTrainingBrief } from "@/lib/coach/v5/teamTrainingBrief";
import { runDissectBackfill } from "@/lib/coach/v5/dissectBackfill";

const req = (body: unknown = {}) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = { params: Promise.resolve({ id: "s1" }) };
const noModel = () => {
  for (const f of [generatePrep, answerPrepQuestion, generateTeamTrainingBrief, runDissectBackfill]) expect(f).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  user = { id: "u1" };
  profile = { role: "agent", company_id: "co-A", sales_coach_role: null };
  vi.mocked(getCurrentCompanyId).mockResolvedValue("co-A");
  vi.mocked(getSession).mockResolvedValue({ id: "s1" } as never);
  vi.mocked(isSalesCoachManager).mockReturnValue(false);
});

const all = () => [prep(req(), ctx), prepQa(req({ question: "What price?" }), ctx), brief(req({})), backfill(req())];

describe("sales-coach paid generations", () => {
  it("401 for a signed-out caller on all four, with no model call", async () => {
    user = null;
    expect((await Promise.all(all())).map((r) => r.status)).toEqual([401, 401, 401, 401]);
    noModel();
  });

  it("403 with no company on all four, with no model call", async () => {
    vi.mocked(getCurrentCompanyId).mockResolvedValue(null);
    profile = { role: "agent", company_id: null, sales_coach_role: null };
    vi.mocked(isSalesCoachManager).mockReturnValue(true);
    expect((await Promise.all(all())).map((r) => r.status)).toEqual([403, 403, 403, 403]);
    noModel();
  });

  it("prep and prep questions 404 on a session the caller cannot read", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await prep(req(), ctx)).status).toBe(404);
    expect((await prepQa(req({ question: "What price?" }), ctx)).status).toBe(404);
    noModel();
  });

  it("the team brief and the backfill are refused for a non-manager", async () => {
    expect((await brief(req({}))).status).toBe(403);
    expect((await backfill(req())).status).toBe(403);
    noModel();
  });

  it("a readable session reaches prep with the caller's company", async () => {
    vi.mocked(generatePrep).mockResolvedValue({ ok: true } as never);
    expect((await prep(req(), ctx)).status).toBe(200);
    expect(generatePrep).toHaveBeenCalledWith({ companyId: "co-A", session: { id: "s1" } });
  });

  it("a manager's backfill runs for their own company", async () => {
    vi.mocked(isSalesCoachManager).mockReturnValue(true);
    vi.mocked(runDissectBackfill).mockResolvedValue({ done: 0 } as never);
    expect((await backfill(req())).status).toBe(200);
    expect(runDissectBackfill).toHaveBeenCalledWith(expect.objectContaining({ companyId: "co-A" }));
  });
});
