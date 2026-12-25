import { describe, it, expect, vi, beforeEach } from "vitest";
import { dealDraftRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-25): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : "won"),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

/**
 * POST /api/coach/remote/prospects/:pid/pre-meeting-draft (C-AI-47). Pinned: drafts from the deal's newest calls (up to
 * 5) as the asker with the booked time, nothing saved; refuses with no AI call a closed deal, one with no call booked
 * today or later, a contact not on the deal, or no transcribed call; a suppression reads as suppressed; failed reads are
 * 500s; an empty answer or one that adds a link is a 502, never a draft.
 */
const PID = "22222222-2222-4222-8222-222222222222";
const C1 = "33333333-3333-4333-8333-333333333333";
const st = vi.hoisted(() => ({
  deals: [] as unknown[] | null,
  contacts: [] as unknown[],
  calls: { calls: [], linked: 0 } as { calls: unknown[]; linked: number } | "failed",
  ask: vi.fn(),
}));
// The company's day (revenue/daily companyToday) is tested on its own; these tests keep the UTC date they were written with.
vi.mock("@/lib/coach/remote/revenue/daily", () => ({ companyToday: async () => new Date().toISOString().slice(0, 10) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: st.ask }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async () => st.deals) }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.calls) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => {
  class AccountReadError extends Error {}
  return { AccountReadError, contactsOfDeal: vi.fn(async () => st.contacts) };
});
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }), { params: Promise.resolve({ pid: PID }) });
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const deal = (o: Record<string, unknown> = {}) => ({ id: PID, name: "Acme", status: "open", nextCallDate: inDays(2), nextCallTime: "14:00:00", ...o });
const call = (id: string) => ({ sessionId: id, startedAt: "2026-12-01T10:00:00Z", lines: [], version: 1 });

beforeEach(() => {
  st.deals = [deal()];
  st.contacts = [{ id: C1, name: "Dana Smith", role: "champion" }];
  st.calls = { calls: ["s1", "s2", "s3", "s4", "s5", "s6"].map(call), linked: 6 };
  st.ask.mockReset();
  st.ask.mockResolvedValue({ ok: true, chatId: null, answer: "Hi Dana,\nLooking forward to Tuesday [2].", citations: [{ ref: 2 }], suppressed: false });
});

describe("pre-meeting-draft route (C-AI-47)", () => {
  it("drafts from the newest 5 calls to the chosen contact with the booked time, unsaved", async () => {
    const r = await post({ contactId: C1 });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.draft).toContain("Looking forward");
    expect(j.sessionIds).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(j.when).toMatch(/ at 14:00$/);
    const a = st.ask.mock.calls[0]![0];
    expect(a).toMatchObject({ save: false, chatId: null, userId: "u1" });
    expect(a.question).toContain("TO Dana Smith");
    expect(a.question).toContain(j.when);
  });
  it("refuses with no AI call: closed, no upcoming call, unknown contact, no calls", async () => {
    for (const d of [deal({ status: "won" }), deal({ nextCallDate: null }), deal({ nextCallDate: inDays(-1) })]) {
      st.deals = [d];
      expect((await post({})).status).toBe(409);
    }
    st.deals = [deal()];
    expect((await post({ contactId: "44444444-4444-4444-8444-444444444444" })).status).toBe(404);
    st.calls = { calls: [], linked: 0 };
    expect((await post({})).status).toBe(409);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("suppressed reads as suppressed; failed reads are 500; empty or linked answers are 502", async () => {
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: "", citations: [], suppressed: true });
    expect(await (await post({})).json()).toEqual({ draft: null, suppressed: true });
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: "See https://x.example", citations: [], suppressed: false });
    expect((await post({})).status).toBe(502);
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: "  ", citations: [], suppressed: false });
    expect((await post({})).status).toBe(502);
    st.deals = null;
    expect((await post({})).status).toBe(500);
    st.deals = [deal()];
    st.calls = "failed";
    expect((await post({})).status).toBe(500);
  });
});

describe("pre-meeting draft run claim (sweep 2026-12-25)", () => {
  it("allowed: holds the asker's key for the deal and the contact, and gives it back when the draft ends", async () => {
    expect((await post({ contactId: C1 })).status).toBe(200);
    const key = dealDraftRunKey("u1", "pre-meeting", { dealId: PID, contactId: C1 });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    await post({});
    expect(claims.calls[2]![1]).toBe(dealDraftRunKey("u1", "pre-meeting", { dealId: PID, contactId: null }));
    expect(claims.calls[2]![1]).not.toBe(key);
  });
  it("refused: the same deal and contact pressed again while it is written is a 409 busy answer, and nothing is paid for", async () => {
    const key = dealDraftRunKey("u1", "pre-meeting", { dealId: PID, contactId: C1 });
    claims.held.add(key);
    const r = await post({ contactId: C1 });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.ask).not.toHaveBeenCalled();
    expect(claims.calls).toEqual([["claim", key]]);
  });
  it("released when the run fails; a refusal before the run takes no claim", async () => {
    st.ask.mockRejectedValueOnce(new Error("model down"));
    await expect(post({})).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
    claims.calls = [];
    st.calls = { calls: [], linked: 0 };
    expect((await post({})).status).toBe(409);
    st.deals = [];
    expect((await post({})).status).toBe(404);
    expect(claims.calls).toEqual([]);
  });
});
