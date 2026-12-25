import { describe, it, expect, vi, beforeEach } from "vitest";
import { claimOnce, releaseOnce, releaseStaleOnce } from "@/lib/coach/remote/onceClaims";
// The run claim (sweep 2026-12-25) is exercised in aiRunClaim.test.ts; here every run wins it.
vi.mock("@/lib/coach/remote/onceClaims", () => ({ claimOnce: vi.fn(async () => "won"), releaseOnce: vi.fn(async () => {}), releaseStaleOnce: vi.fn(async () => false) }));

/**
 * POST /api/coach/sales-session/review — generates the post-call growth review. Routine contract coverage
 * (session access is RLS-scoped via getSession, so tenant isolation is the RLS layer's job, guarded by
 * rls-audit). This pins the route's own contract: 401 unauth, 404 for an inaccessible session, and a 200 that
 * returns the generated review. generateSalesReview is mocked (the LLM is not exercised here).
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const adminInsert = vi.fn(async (_row: unknown) => ({ error: null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: adminInsert }) }) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => [{ id: "s0", speaker: "agent", text: "hi", seq: 0 }]),
}));
vi.mock("@/lib/coach/v5/salesReview", () => ({
  generateSalesReview: vi.fn(async () => ({ hasSignal: true, strengths: [{ point: "opened well" }], growthAreas: [] })),
}));

import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { getSession } from "@/lib/data/salesCoach";
import { generateSalesReview } from "@/lib/coach/v5/salesReview";
import { POST, GET, maxDuration } from "../route";

// A chainable events-query stub that terminates in maybeSingle → { data }.
const eventsChain = (payload: unknown) => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) chain[m] = () => chain;
  chain.maybeSingle = async () => ({ data: payload ? { payload } : null });
  return chain;
};

const setAuth = (userId: string | null, eventPayload: unknown = null) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({ insert: async () => ({ error: null }), ...eventsChain(eventPayload) }),
  });

const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const getReq = (sessionId: string | null) =>
  ({ nextUrl: { searchParams: { get: () => sessionId } } }) as unknown as Parameters<typeof GET>[0];

beforeEach(() => {
  vi.clearAllMocks();
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("co1");
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    clientLabel: "Acme", context: "in_person", companyId: "co1", agentId: "rep1",
  });
});

describe("POST /review", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }))).status).toBe(401);
  });

  it("a call started without the rubric (0565) is reviewed told so; a scored call is not", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      clientLabel: "Acme", context: "phone", companyId: "co1", agentId: "rep1", rubricScored: false,
    });
    await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }));
    expect((generateSalesReview as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toMatchObject({ rubric: false });
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      clientLabel: "Acme", context: "phone", companyId: "co1", agentId: "rep1", rubricScored: true,
    });
    await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }));
    expect((generateSalesReview as unknown as ReturnType<typeof vi.fn>).mock.calls[1]![0]).toMatchObject({ rubric: true });
  });

  it("404 when the session isn't found/accessible (RLS-scoped read)", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    expect((await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }))).status).toBe(404);
  });

  it("200 returns the generated review", async () => {
    setAuth("rep1");
    const res = await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.review.hasSignal).toBe(true);
    // Stored by the server, attributed to the caller, about the call they opened.
    expect(adminInsert).toHaveBeenCalledTimes(1);
    expect(adminInsert.mock.calls[0]![0]).toMatchObject({
      company_id: "co1",
      actor: "rep1",
      kind: "coach.sales_review_generated",
      subject: "sales_session:11111111-1111-4111-8111-111111111111",
    });
  });

  it("stores nothing when the call is not readable", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    await POST(req({ sessionId: "11111111-1111-4111-8111-111111111111" }));
    expect(adminInsert).not.toHaveBeenCalled();
  });
});

/**
 * GET /review readback — the peer-rep IDOR gate (2026-08-15). The GET reads the stored review out of the
 * company-wide `events` table, so it MUST first prove session access via getSession (owner-or-manager RLS).
 * These pin the 404 branch behaviourally — the structural guard (sessionArtifactReadGate.test.ts) proves the
 * getSession CALL exists; this proves it actually blocks a peer and lets the owner/manager through.
 */
describe("GET /review readback gate", () => {
  const SID = "11111111-1111-4111-8111-111111111111";

  it("400 when sessionId is missing", async () => {
    setAuth("rep1");
    expect((await GET(getReq(null))).status).toBe(400);
  });

  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await GET(getReq(SID))).status).toBe(401);
  });

  it("404 for a peer rep — getSession is null (the IDOR fix)", async () => {
    setAuth("peer2");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    expect((await GET(getReq(SID))).status).toBe(404);
  });

  it("200 with the stored review for the owner/manager — getSession non-null", async () => {
    setAuth("rep1", { strengths: [{ point: "opened well" }], growth_areas: [] });
    const res = await GET(getReq(SID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.review.hasSignal).toBe(true);
  });
});

describe("/review on a meeting or huddle (review 2026-12-15)", () => {
  const SID2 = "22222222-2222-4222-8222-222222222222";
  it("POST refuses with 409 and never runs the review engine", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ clientLabel: "Standup", context: "in_person", companyId: "co1", agentId: "rep1", sessionKind: "huddle" });
    const { generateSalesReview } = await import("@/lib/coach/v5/salesReview");
    const res = await POST(req({ sessionId: SID2 }));
    expect(res.status).toBe(409);
    expect(generateSalesReview).not.toHaveBeenCalled();
    expect(adminInsert).not.toHaveBeenCalled();
  });

  it("GET does not serve a sales review stored on a meeting before the guard", async () => {
    setAuth("rep1", { strengths: [{ point: "graded on a meeting" }], growth_areas: [] });
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ clientLabel: "Weekly", context: "in_person", companyId: "co1", agentId: "rep1", sessionKind: "meeting" });
    const body = await (await GET(getReq(SID2))).json();
    expect(body.review).toBeNull();
  });
});

describe("POST /review run claim (sweep 2026-12-25)", () => {
  it("claims this call's review, and a second press while one is working answers 409 and pays for nothing", async () => {
    setAuth("rep1");
    const sid = "11111111-1111-4111-8111-111111111111";
    const ok = await POST(req({ sessionId: sid }));
    expect(ok.status).toBe(200);
    expect(claimOnce).toHaveBeenLastCalledWith(expect.anything(), { scope: "ai_run", key: `sales_review:${sid}`, companyId: "co1" });
    expect(releaseOnce).toHaveBeenCalledTimes(1);
    // Review round 43: the stale window is this route's own time limit plus a minute.
    expect(maxDuration).toBe(300);
    expect(releaseStaleOnce).toHaveBeenLastCalledWith(expect.anything(), { scope: "ai_run", key: `sales_review:${sid}`, companyId: "co1" }, (maxDuration + 60) * 1000);
    (claimOnce as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce("taken");
    const calls = (generateSalesReview as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    const busy = await POST(req({ sessionId: sid }));
    expect(busy.status).toBe(409);
    expect((await busy.json()).error).toMatch(/still being worked on/);
    expect((generateSalesReview as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
  });
});
