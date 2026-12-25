import { describe, it, expect, vi, beforeEach } from "vitest";
import { claimOnce, releaseOnce, releaseStaleOnce } from "@/lib/coach/remote/onceClaims";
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
import { runAndStorePivot } from "@/lib/coach/v5/salesPivot";
import { runAndStoreMoments } from "@/lib/coach/v5/salesMoments";
import { runAndStoreIntel } from "@/lib/coach/v5/salesIntel";
import { POST, maxDuration } from "../route";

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

describe("POST summarize ?only=summary", () => {
  it("writes only the brief and answers with it", async () => {
    mock(runAndStoreSummary).mockResolvedValue("Ben wants a quote by Friday.");
    const res = await post("summary");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ summary: "Ben wants a quote by Friday." });
    expect(runAndStoreSummary).toHaveBeenCalledTimes(1);
    expect(runAndStorePivot).not.toHaveBeenCalled();
    expect(runAndStoreMoments).not.toHaveBeenCalled();
    expect(runAndStoreIntel).not.toHaveBeenCalled();
  });

  it("a brief that could not be written says so with a sentence, never 200 with nothing", async () => {
    mock(runAndStoreSummary).mockResolvedValue(null);
    const res = await post("summary");
    expect(res.status).toBe(502);
    expect(typeof (await res.json()).error).toBe("string");
  });

  it("without the parameter every engine still runs", async () => {
    mock(runAndStoreSummary).mockResolvedValue("x");
    await post(null);
    expect(runAndStorePivot).toHaveBeenCalledTimes(1);
    expect(runAndStoreMoments).toHaveBeenCalledTimes(1);
  });
});

describe("POST summarize run claim (sweep 2026-12-25)", () => {
  it("the brief and the full summary share one claim per call; a press while one is working pays for nothing", async () => {
    mock(runAndStoreSummary).mockResolvedValue("x");
    await post("summary");
    expect(claimOnce).toHaveBeenLastCalledWith(expect.anything(), { scope: "ai_run", key: "sales_summary:s1", companyId: "co1" });
    await post(null);
    expect(claimOnce).toHaveBeenLastCalledWith(expect.anything(), { scope: "ai_run", key: "sales_summary:s1", companyId: "co1" });
    expect(releaseOnce).toHaveBeenCalledTimes(2);
    // Review round 45: the stale window is the longest holder's (the server's 300 s post-call run) plus a minute.
    expect(maxDuration).toBe(60);
    expect(releaseStaleOnce).toHaveBeenLastCalledWith(expect.anything(), { scope: "ai_run", key: "sales_summary:s1", companyId: "co1" }, (300 + 60) * 1000);
    vi.clearAllMocks();
    mock(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } });
    mock(claimOnce).mockResolvedValueOnce("taken");
    const res = await post(null);
    expect(res.status).toBe(409);
    expect(runAndStoreSummary).not.toHaveBeenCalled();
    expect(runAndStorePivot).not.toHaveBeenCalled();
  });
});
