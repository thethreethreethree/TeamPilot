import { describe, it, expect, vi, beforeEach } from "vitest";
import { askAccountsRunKey } from "@/lib/coach/remote/askRunKey";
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
import { NextRequest } from "next/server";

/**
 * C-AI-35: Ask over the filtered accounts. The ids only narrow (askAccounts still reads through the caller); bad ids
 * are a 400 before any read or AI call; no ids asks about every account in the scope, as before.
 */
const st = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ caller: true })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/remote/revenue/askAccounts", () => ({
  askAccounts: (a: unknown) => (st.ask(a), Promise.resolve({ ok: true, suppressed: false, answer: "A.", citations: [], accounts: 1, capped: false })),
}));
import { POST } from "../route";
const A = "11111111-1111-4111-8111-111111111111";
const post = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/ask-accounts", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => st.ask.mockClear());

describe("ask-accounts route ids (C-AI-35)", () => {
  it("allowed: ids narrow the ask, duplicates dropped; no ids asks the whole scope", async () => {
    expect((await post({ question: "Which?", scope: "team", ids: [A, A] })).status).toBe(200);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ scope: "team", only: [A], db: { caller: true } });
    await post({ question: "Which?", scope: "team" });
    expect(st.ask.mock.calls[1]![0].only).toBeUndefined();
  });
  it("refused: ids that are not account ids, empty or not a list are a 400 with no ask", async () => {
    for (const ids of [["not-an-id"], [], "x", [42]]) {
      const r = await post({ question: "Which?", scope: "team", ids });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toBe("Which accounts?");
    }
    expect(st.ask).not.toHaveBeenCalled();
  });
});

describe("ask-accounts run claim (sweep 2026-12-25)", () => {
  const B = "22222222-2222-4222-8222-222222222222";
  const history = [{ question: "Which are quiet?", answer: "Acme [A1]." }];
  it("allowed: holds the asker's key for the question, scope, accounts and thread, and gives it back", async () => {
    expect((await post({ question: " Which? ", scope: "team", ids: [B, A, A], history })).status).toBe(200);
    const key = askAccountsRunKey("u1", { question: "Which?", scope: "team", ids: [A, B], history });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    await post({ question: "Which?", scope: "mine" });
    expect(claims.calls[2]![1]).toBe(askAccountsRunKey("u1", { question: "Which?", scope: "mine", ids: null, history: [] }));
  });
  it("refused: the same question pressed again while it answers is a 409 busy answer, and nothing is paid for", async () => {
    const key = askAccountsRunKey("u1", { question: "Which?", scope: "mine", ids: null, history: [] });
    claims.held.add(key);
    const r = await post({ question: "Which?" });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.ask).not.toHaveBeenCalled();
    expect(claims.calls).toEqual([["claim", key]]);
  });
  it("a refusal before the run takes no claim", async () => {
    expect((await post({ question: "hi" })).status).toBe(400);
    expect((await post({ question: "Which?", ids: ["x"] })).status).toBe(400);
    expect(claims.calls).toEqual([]);
  });
});
