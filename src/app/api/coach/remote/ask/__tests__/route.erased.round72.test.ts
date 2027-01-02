import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Supervisor round 72 (B1): a deal's Ask passes every call linked to the deal, an erased one included, so its answer
 * listed the erased call and could never be saved as a document. An erased call has no words left: the Ask leaves it
 * out, reads the others, and says which calls it read. All of them erased: nothing is paid for, and it says why.
 */
const st = vi.hoisted(() => ({ erased: [] as string[], ask: vi.fn(), deep: vi.fn(), rec: vi.fn() }));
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
const rec = vi.hoisted(() => ({ deal: { text: "DEAL: Acme, stage Proposal" } as unknown }));
vi.mock("@/lib/coach/remote/revenue/dealRecord", () => ({ loadDealRecord: vi.fn(async () => rec.deal), loadAccountRecord: vi.fn(), loadContactRecord: vi.fn() }));
vi.mock("@/lib/coach/remote/askCoach", () => ({
  ASK_NOTES_MAX: 8000,
  DEEP_BATCH: 10,
  DEEP_MAX: 50,
  listChats: vi.fn(),
  listRecentChats: vi.fn(),
  askCoach: (a: unknown) => (st.ask(a), Promise.resolve({ ok: true, answer: "A.", chatId: "ch1", citations: [], suppressed: false, saved: true })),
  askRecordOnly: (a: unknown) => (st.rec(a), Promise.resolve({ ok: true, answer: "R.", suppressed: false })),
  askCoachDeep: (a: unknown) => (st.deep(a), Promise.resolve({ ok: true, answer: "D.", citations: [], suppressed: false, batches: 2, skipped: 0 })),
}));
import { POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/ask", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => { st.erased = []; st.ask.mockClear(); st.deep.mockClear(); st.rec.mockClear(); rec.deal = { text: "DEAL: Acme, stage Proposal" }; });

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
  it("a deep question left with 10 or fewer calls is answered as a regular one over the calls left (supervisor round 73)", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    st.erased = ["s0", "s1", "s2"];
    const res = await post({ question: "Themes?", sessionIds: ids, deep: true });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ answer: "A.", chatId: "ch1", saved: true, sessionIds: ids.slice(3) });
    expect(st.deep).not.toHaveBeenCalled();
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ sessionIds: ids.slice(3) });
  });
  it("a deep question still over 10 calls after erased ones are left out stays deep", async () => {
    const ids = Array.from({ length: 14 }, (_, i) => `s${i}`);
    st.erased = ["s0", "s1"];
    const res = await post({ question: "Themes?", sessionIds: ids, deep: true });
    expect(res.status).toBe(200);
    expect(st.deep.mock.calls[0]![0]).toMatchObject({ sessionIds: ids.slice(2) });
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("with nothing erased, every call is read", async () => {
    const res = await post({ question: "What's blocking?", sessionIds: ["s1", "s2"] });
    expect((await res.json()).sessionIds).toEqual(["s1", "s2"]);
  });
});

const DEAL = "72000000-0000-4000-8000-000000000001";
describe("cross-exam round 73: a deal whose named calls were all erased", () => {
  it("is answered from the deal's record alone, with no call read", async () => {
    st.erased = ["s1"];
    const res = await post({ question: "Where does this stand?", sessionIds: ["s1"], prospectId: DEAL });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ answer: "R.", recordOnly: true, saved: false, citations: [] });
    expect(st.rec).toHaveBeenCalledTimes(1);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("a record the asker can't open, with every call erased, says the call was erased, in words about asking", async () => {
    st.erased = ["s1"];
    rec.deal = "hidden";
    const res = await post({ question: "Where does this stand?", sessionIds: ["s1"], prospectId: DEAL });
    expect(res.status).toBe(410);
    expect((await res.json()).error).toBe("This call was erased at a customer's request, so there's nothing left in it to ask about.");
    expect(st.rec).not.toHaveBeenCalled();
  });
  it("an empty record, with every call erased, is not asked about", async () => {
    st.erased = ["s1"];
    rec.deal = { text: "", empty: true };
    const res = await post({ question: "Where does this stand?", sessionIds: ["s1"], prospectId: DEAL });
    expect(res.status).toBe(410);
    expect(st.rec).not.toHaveBeenCalled();
  });
  it("with no record, one erased call is a 410 in words about asking", async () => {
    st.erased = ["s1"];
    const res = await post({ question: "What's blocking?", sessionIds: ["s1"] });
    expect(res.status).toBe(410);
    expect((await res.json()).error).toBe("This call was erased at a customer's request, so there's nothing left in it to ask about.");
  });
});
