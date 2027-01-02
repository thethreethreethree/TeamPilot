import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Supervisor round 72 (B1): a deal's Ask passes every call linked to the deal, an erased one included, so its answer
 * listed the erased call and could never be saved as a document. An erased call has no words left: the Ask leaves it
 * out, reads the others, and says which calls it read. All of them erased: nothing is paid for, and it says why.
 */
const st = vi.hoisted(() => ({ erased: [] as string[], ask: vi.fn(), deep: vi.fn() }));
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: async (_a: unknown, run: (c: string) => Promise<unknown>) => run("won") }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: () => ({ select: () => ({ in: async (_k: string, ids: string[]) => ({ data: ids.map((id) => ({ id, erased_at: st.erased.includes(id) ? "2027-01-02T10:00:00Z" : null })), error: null }) }) }),
  })),
}));
vi.mock("@/lib/coach/remote/revenue/dealRecord", () => ({ loadDealRecord: vi.fn(), loadAccountRecord: vi.fn(), loadContactRecord: vi.fn() }));
vi.mock("@/lib/coach/remote/askCoach", () => ({
  ASK_NOTES_MAX: 8000,
  DEEP_BATCH: 10,
  DEEP_MAX: 50,
  listChats: vi.fn(),
  listRecentChats: vi.fn(),
  askCoach: (a: unknown) => (st.ask(a), Promise.resolve({ ok: true, answer: "A.", chatId: "ch1", citations: [], suppressed: false, saved: true })),
  askRecordOnly: vi.fn(),
  askCoachDeep: (a: unknown) => (st.deep(a), Promise.resolve({ ok: true, answer: "D.", citations: [], suppressed: false, batches: 2, skipped: 0 })),
}));
import { POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/ask", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => { st.erased = []; st.ask.mockClear(); st.deep.mockClear(); });

describe("supervisor round 72: an Ask naming an erased call", () => {
  it("reads the other calls and says which it read", async () => {
    st.erased = ["s2"];
    const res = await post({ question: "What's blocking?", sessionIds: ["s1", "s2", "s3"] });
    expect(res.status).toBe(200);
    expect((await res.json()).sessionIds).toEqual(["s1", "s3"]);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ sessionIds: ["s1", "s3"] });
  });
  it("with every call erased, nothing is paid for and it says why", async () => {
    st.erased = ["s1", "s2"];
    const res = await post({ question: "What's blocking?", sessionIds: ["s1", "s2"] });
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "These calls were erased at a customer's request, so there's nothing left in them to ask about.", erased: true });
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("a deep question left with too few calls says how many are left", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    st.erased = ["s0", "s1", "s2"];
    const res = await post({ question: "Themes?", sessionIds: ids, deep: true });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("3 of these calls were erased at a customer's request, leaving 9. Ask about those as a regular question.");
    expect(st.deep).not.toHaveBeenCalled();
  });
  it("with nothing erased, every call is read", async () => {
    const res = await post({ question: "What's blocking?", sessionIds: ["s1", "s2"] });
    expect((await res.json()).sessionIds).toEqual(["s1", "s2"]);
  });
});
