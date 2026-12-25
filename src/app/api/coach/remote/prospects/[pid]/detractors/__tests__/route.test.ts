import { describe, it, expect, vi, beforeEach } from "vitest";
import { detractorsRunKey } from "@/lib/coach/remote/askRunKey";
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
 * POST /api/coach/remote/prospects/:pid/detractors (C-DEAL-70). Pinned: reads the deal's newest calls (up to 8) as the
 * asker, nothing saved; the rep's guess and the contact list go into the question; no calls → 409 with no AI call; the
 * coach's suppression is consumed; failed reads are 500s, never an empty answer.
 */
const PID = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({
  deals: [] as unknown[] | null,
  contacts: [] as unknown[],
  contactsFail: false,
  calls: { calls: [], linked: 0 } as { calls: unknown[]; linked: number } | "failed",
  ask: vi.fn(),
}));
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
  return {
    AccountReadError,
    ROLE_LABEL: { decision_maker: "Decision maker", champion: "Champion", user: "User", other: "Other" },
    contactsOfDeal: vi.fn(async () => {
      if (st.contactsFail) throw new AccountReadError("boom");
      return st.contacts;
    }),
  };
});
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }), { params: Promise.resolve({ pid: PID }) });
const call = (id: string) => ({ sessionId: id, startedAt: "2026-12-01T10:00:00Z", lines: [], version: 1 });

beforeEach(() => {
  st.deals = [{ id: PID, status: "open" }];
  st.contacts = [{ id: "c1", name: "Dana Smith", role: "champion" }];
  st.contactsFail = false;
  st.calls = { calls: Array.from({ length: 10 }, (_, i) => call(`s${i}`)), linked: 10 };
  st.ask.mockReset();
  st.ask.mockResolvedValue({ ok: true, chatId: null, answer: "Lee [1] pushed back on price; not on the contact list.", citations: [{ ref: 1, sessionId: "s0", seq: 3, atMs: 1000 }], suppressed: false });
});

describe("hidden detractors", () => {
  it("asks over the newest 8 calls, unsaved, with the contact list and the rep's guess", async () => {
    const r = await post({ guess: "Lee in finance" });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.answer).toMatch(/Lee \[1\]/);
    expect(j.citations).toHaveLength(1);
    const a = st.ask.mock.calls[0]![0] as { sessionIds: string[]; save: boolean; question: string };
    expect(a.sessionIds).toHaveLength(8);
    // The route asks for 8 calls; the default (5) made the slice a no-op (review 2026-12-14).
    expect(vi.mocked(loadDealCalls).mock.calls.at(-1)?.[2]).toMatchObject({ maxCalls: 8 });
    expect(a.save).toBe(false);
    expect(a.question).toContain("- Dana Smith (Champion)");
    expect(a.question).toContain('"Lee in finance"');
  });
  it("no transcribed call is a 409 and no AI call", async () => {
    st.calls = { calls: [], linked: 0 };
    expect((await post({})).status).toBe(409);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("suppressed is said; failed reads are 500s; a deal not found is 404", async () => {
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: null, citations: [], suppressed: true });
    expect(await (await post({})).json()).toEqual({ answer: null, suppressed: true });
    st.contactsFail = true;
    expect((await post({})).status).toBe(500);
    st.contactsFail = false;
    st.calls = "failed";
    expect((await post({})).status).toBe(500);
    st.deals = [];
    expect((await post({})).status).toBe(404);
  });
});

describe("detractors run claim (sweep 2026-12-25)", () => {
  it("allowed: holds the asker's key for the deal and the guess, and gives it back when the read ends", async () => {
    expect((await post({ guess: "Lee in finance" })).status).toBe(200);
    const key = detractorsRunKey("u1", { dealId: PID, guess: "Lee in finance" });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    await post({});
    expect(claims.calls[2]![1]).toBe(detractorsRunKey("u1", { dealId: PID, guess: null }));
    expect(claims.calls[2]![1]).not.toBe(key);
  });
  it("refused: the same deal and guess pressed again while it runs is a 409 busy answer, and nothing is paid for", async () => {
    const key = detractorsRunKey("u1", { dealId: PID, guess: null });
    claims.held.add(key);
    const r = await post({});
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
