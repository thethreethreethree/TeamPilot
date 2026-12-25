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
 * POST /api/coach/remote/prospects/:pid/rescue-draft (C-AI-14). Pinned: drafts from the deal's newest calls (up to 5) as
 * the asker around the deal's own warnings at the company's limits, nothing saved; refuses — with no AI call — a closed
 * deal, one with no warning an email can answer, a contact not on the deal, or no transcribed call; a suppression reads
 * as suppressed; failed reads are 500s; an empty answer or one that adds a link is a 502, never a draft.
 */
const PID = "22222222-2222-4222-8222-222222222222";
const C1 = "33333333-3333-4333-8333-333333333333";
const st = vi.hoisted(() => ({
  deals: [] as unknown[] | null,
  contacts: [] as unknown[],
  contactsFail: false,
  calls: { calls: [], linked: 0 } as { calls: unknown[]; linked: number } | "failed",
  limitsFail: false,
  quietDays: 21,
  ask: vi.fn(),
  asked: [] as unknown[],
}));
// The company's day (revenue/daily companyToday) is tested on its own; these tests keep the UTC date they were written with.
vi.mock("@/lib/coach/remote/revenue/daily", () => ({
  companyToday: async () => new Date().toISOString().slice(0, 10),
  companyTimeZone: async () => "UTC",
  dayIn: () => new Date().toISOString().slice(0, 10),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: st.ask }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async (_db: unknown, _r: unknown, o: unknown) => (st.asked.push(o), st.deals)) }));
vi.mock("@/lib/coach/remote/revenue/riskLimits", async () => {
  const { DEFAULT_RISK_LIMITS } = await import("@/lib/coach/remote/dealRisk");
  return { readRiskLimits: vi.fn(async () => { if (st.limitsFail) throw new Error("down"); return { limits: { ...DEFAULT_RISK_LIMITS, quietDays: st.quietDays }, custom: true }; }) };
});
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.calls) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => {
  class AccountReadError extends Error {}
  return {
    AccountReadError,
    contactsOfDeal: vi.fn(async () => {
      if (st.contactsFail) throw new AccountReadError("boom");
      return st.contacts;
    }),
  };
});
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown, pid = PID) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }), { params: Promise.resolve({ pid }) });
const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
// Gone quiet: no call for 40 days; a next call booked and a to-do due, so it's the only warning.
const deal = (o: Record<string, unknown> = {}) => ({ id: PID, name: "Acme", status: "open", amount: 1000, nextCallDate: day(-5).slice(0, 10), lastCallAt: day(40), createdAt: day(90), nextTodo: { due: day(-3).slice(0, 10) }, ...o });
const call = (id: string) => ({ sessionId: id, startedAt: "2026-12-01T10:00:00Z", lines: [], version: 1 });

beforeEach(() => {
  st.deals = [deal()];
  st.contacts = [{ id: C1, name: "Dana Smith", role: "champion" }];
  st.contactsFail = false;
  st.limitsFail = false;
  st.quietDays = 21;
  st.calls = { calls: ["s1", "s2", "s3", "s4", "s5", "s6"].map(call), linked: 6 };
  st.asked = [];
  st.ask.mockReset();
  st.ask.mockResolvedValue({ ok: true, chatId: null, answer: "Hi Dana,\nYour renewal is coming up [3].", citations: [{ ref: 3 }], suppressed: false });
});

describe("rescue draft (C-AI-14)", () => {
  it("allowed: drafts around the deal's warnings from up to 5 newest calls, as the asker, to the picked contact, nothing saved", async () => {
    const r = await post({ contactId: C1 });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.draft).toBe("Hi Dana,\nYour renewal is coming up.");
    expect(j.reasons).toEqual(["gone_quiet"]);
    expect(j.sessionIds).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    const a = st.ask.mock.calls[0]![0];
    expect(a).toMatchObject({ companyId: "co1", userId: "u1", sessionIds: ["s1", "s2", "s3", "s4", "s5"], chatId: null, save: false });
    expect(a.question).toMatch(/TO Dana Smith/);
    expect(a.question).toMatch(/No call or reply in 21\+ days/); // the company's own limit, in words
    expect(st.asked).toEqual([{ companyId: "co1", ids: [PID] }]);
  });
  it("the company's limit decides: under it the deal isn't quiet, so there is nothing to answer", async () => {
    st.quietDays = 60;
    expect((await post({})).status).toBe(409);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("refused with no AI call: closed, a warning only the rep's records can fix, unknown deal, a contact not on the deal, no transcribed call", async () => {
    st.deals = [deal({ status: "won" })];
    expect((await post({})).status).toBe(409);
    st.deals = [deal({ lastCallAt: day(1), nextTodo: null })]; // only "no to-do": fixed in the deal, not by email
    expect((await post({})).status).toBe(409);
    st.deals = [];
    expect((await post({})).status).toBe(404);
    expect((await post({}, "not-a-uuid")).status).toBe(404);
    st.deals = [deal()];
    st.contacts = [];
    expect((await post({ contactId: C1 })).status).toBe(404);
    st.contacts = [{ id: C1, name: "Dana Smith" }];
    st.calls = { calls: [], linked: 2 };
    expect((await post({})).status).toBe(409);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("suppressed (the coach's verdict) reads as suppressed", async () => {
    st.ask.mockResolvedValue({ ok: true, chatId: null, answer: null, citations: [], suppressed: true });
    expect(await (await post({})).json()).toEqual({ draft: null, suppressed: true });
  });
  it("failed reads are 500s; an empty answer or an added link is a 502, never a draft", async () => {
    st.deals = null;
    expect((await post({})).status).toBe(500);
    st.deals = [deal()];
    st.limitsFail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({})).status).toBe(500);
    st.limitsFail = false;
    st.contactsFail = true;
    expect((await post({ contactId: C1 })).status).toBe(500);
    st.contactsFail = false;
    st.calls = "failed";
    expect((await post({})).status).toBe(500);
    st.calls = { calls: [call("s1")], linked: 1 };
    st.ask.mockResolvedValue({ ok: true, chatId: null, answer: " [2] ", citations: [], suppressed: false });
    expect((await post({})).status).toBe(502);
    st.ask.mockResolvedValue({ ok: true, chatId: null, answer: "Book here https://evil.example/x", citations: [], suppressed: false });
    expect((await post({})).status).toBe(502);
  });
});

describe("rescue draft run claim (sweep 2026-12-25)", () => {
  it("allowed: holds the asker's key for the deal and the contact, and gives it back when the draft ends", async () => {
    expect((await post({ contactId: C1 })).status).toBe(200);
    const key = dealDraftRunKey("u1", "rescue", { dealId: PID, contactId: C1 });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    await post({});
    expect(claims.calls[2]![1]).toBe(dealDraftRunKey("u1", "rescue", { dealId: PID, contactId: null }));
    expect(claims.calls[2]![1]).not.toBe(key);
  });
  it("refused: the same deal and contact pressed again while it is written is a 409 busy answer, and nothing is paid for", async () => {
    const key = dealDraftRunKey("u1", "rescue", { dealId: PID, contactId: C1 });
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
