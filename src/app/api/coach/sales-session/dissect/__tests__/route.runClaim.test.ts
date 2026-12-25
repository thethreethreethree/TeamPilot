import { describe, it, expect, vi, beforeEach } from "vitest";
import { claimOnce, releaseOnce, releaseStaleOnce } from "@/lib/coach/remote/onceClaims";

// POST /dissect: one paid run per call at a time (sweep 2026-12-25).
vi.mock("@/lib/coach/remote/onceClaims", () => ({ claimOnce: vi.fn(async () => "won"), releaseOnce: vi.fn(async () => {}), releaseStaleOnce: vi.fn(async () => false) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/api/callerCompanyId", () => ({ callerCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) } })) }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(async () => ({ clientLabel: "Acme", context: "in_person", sessionKind: "sales" })),
  getSessionTranscript: vi.fn(async () => [{ id: "a", speaker: "agent", text: "hi", seq: 0 }]),
}));
vi.mock("@/lib/coach/v5/salesDissect", () => ({ runAndStoreDissect: vi.fn(async () => ({ hasSignal: true, strengths: [] })) }));

import { runAndStoreDissect } from "@/lib/coach/v5/salesDissect";
import { POST, maxDuration } from "../route";

const SID = "11111111-1111-4111-8111-111111111111";
const post = () => POST({ json: async () => ({ sessionId: SID }) } as unknown as Parameters<typeof POST>[0]);
const mock = (x: unknown) => x as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  mock(claimOnce).mockResolvedValue("won");
});

describe("POST /dissect run claim", () => {
  it("claims this call's dissect, runs it once, and gives the claim back", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(claimOnce).toHaveBeenCalledWith({}, { scope: "ai_run", key: `sales_dissect:${SID}`, companyId: "co1" });
    expect(runAndStoreDissect).toHaveBeenCalledTimes(1);
    expect(releaseOnce).toHaveBeenCalledTimes(1);
  });

  // Review round 43: a window of 0 would let a second press clear a claim a run still holds and pay twice. Review round
  // 45: the server's own post-call run holds this key for up to 300 s, so the window is the longest holder's plus a minute.
  it("clears only a claim older than the longest holder's time limit plus a minute", async () => {
    await post();
    expect(maxDuration).toBe(60);
    expect(releaseStaleOnce).toHaveBeenCalledWith({}, { scope: "ai_run", key: `sales_dissect:${SID}`, companyId: "co1" }, (300 + 60) * 1000);
  });

  it("a second press while one is working answers 409 and pays for nothing", async () => {
    mock(claimOnce).mockResolvedValue("taken");
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/still being worked on/);
    expect(runAndStoreDissect).not.toHaveBeenCalled();
  });
});
