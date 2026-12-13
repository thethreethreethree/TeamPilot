import { describe, it, expect, vi, beforeEach } from "vitest";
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
