import { describe, it, expect, vi, beforeEach } from "vitest";
// The run claim (sweep 2026-12-25) is exercised in aiRunClaim.test.ts; here every run wins it.
vi.mock("@/lib/coach/remote/onceClaims", () => ({ claimOnce: vi.fn(async () => "won"), releaseOnce: vi.fn(async () => {}), releaseStaleOnce: vi.fn(async () => false) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

/**
 * POST ?only=summary rewrites just the call brief (2026-12-24): one AI call for an old long brief, never the timeline,
 * pivot and intel again.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(async () => ({ sessionKind: "sales", context: "remote", outcome: null })),
  getSessionTranscript: vi.fn(async () => [{ id: "a", speaker: "agent", text: "hi", seq: 0 }]),
}));
vi.mock("@/lib/coach/v5/salesOnly", () => ({ isSalesCall: () => true, NOT_A_SALES_CALL: { error: "x" } }));
vi.mock("@/lib/coach/v5/salesSummary", () => ({ runAndStoreSummary: vi.fn() }));
vi.mock("@/lib/coach/v5/salesPivot", () => ({ runAndStorePivot: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/salesMoments", () => ({ runAndStoreMoments: vi.fn(async () => []) }));
vi.mock("@/lib/coach/v5/salesIntel", () => ({ runAndStoreIntel: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/engineTimeout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coach/v5/engineTimeout")>()),
  withEngineTimeout: (p: Promise<unknown>) => p,
}));

import { createClient } from "@/lib/supabase/server";
import { runAndStoreSummary } from "@/lib/coach/v5/salesSummary";
import { POST } from "../route";

const post = (only: string | null) =>
  POST(
    { nextUrl: new URL(`http://x/api/coach/sales-session/s1/summarize${only ? `?only=${only}` : ""}`), headers: new Headers() } as unknown as Parameters<typeof POST>[0],
    { params: Promise.resolve({ id: "s1" }) } as unknown as Parameters<typeof POST>[1],
  );
const mock = (x: unknown) => x as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  mock(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } });
});
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { getSession } from "@/lib/data/salesCoach";

describe("?only=summary (cross-exam round 19) is behind every gate the full summarize has", () => {
  it("signed out: 401, no AI call", async () => {
    mock(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });
    const res = await post("summary");
    expect(res.status).toBe(401);
    expect(runAndStoreSummary).not.toHaveBeenCalled();
  });
  it("no company: 403, no AI call", async () => {
    mock(getCurrentCompanyId).mockResolvedValueOnce(null);
    const res = await post("summary");
    expect(res.status).toBe(403);
    expect(runAndStoreSummary).not.toHaveBeenCalled();
  });
  it("a session the caller may not read: 404, no AI call", async () => {
    mock(getSession).mockResolvedValueOnce(null);
    const res = await post("summary");
    expect(res.status).toBe(404);
    expect(runAndStoreSummary).not.toHaveBeenCalled();
  });
  it("the company id passed to the AI call is the caller's", async () => {
    mock(runAndStoreSummary).mockResolvedValue("x");
    await post("summary");
    expect(mock(runAndStoreSummary).mock.calls[0]?.[0]).toMatchObject({ companyId: "co1", actorId: "u1", sessionId: "s1" });
  });
});
