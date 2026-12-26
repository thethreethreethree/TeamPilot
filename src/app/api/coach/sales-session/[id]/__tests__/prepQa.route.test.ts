import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { prepQaRunKey } from "@/lib/coach/v5/paidRunKeys";

/**
 * POST /api/coach/sales-session/[id]/prep-qa (sweep 2026-12-26). The coach's answer to a question before a call is never
 * stored, so a second press while the first was still being written paid again. The route now holds a run claim keyed on
 * the asker, the call and a hash of the question: the same question again is a 409 busy answer and is paid for once.
 */
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["claim", c.key]);
    if (claims.held.has(c.key)) return "taken";
    claims.held.add(c.key);
    return "won";
  },
  releaseOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["release", c.key]);
    claims.held.delete(c.key);
  },
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } })) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
const S1 = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: S1 })) }));
vi.mock("@/lib/coach/v5/salesPrepQA", () => ({ answerPrepQuestion: vi.fn() }));

import { answerPrepQuestion } from "@/lib/coach/v5/salesPrepQA";
import { POST } from "../prep-qa/route";

const ask = (question: string) =>
  POST(new Request("http://x/api", { method: "POST", body: JSON.stringify({ question }), headers: { "Content-Type": "application/json" } }) as never, { params: Promise.resolve({ id: S1 }) });
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
  vi.mocked(answerPrepQuestion).mockReset();
});

describe("POST prep-qa run claim", () => {
  it("the same question while the first is still being answered gets 409 and is paid for once", async () => {
    let finish: (v: unknown) => void = () => {};
    vi.mocked(answerPrepQuestion).mockImplementationOnce(() => new Promise((r) => { finish = r as (v: unknown) => void; }) as never);
    const first = ask("How do I handle price?");
    await vi.waitFor(() => expect(answerPrepQuestion).toHaveBeenCalledTimes(1));
    const second = await ask("How do I handle price?");
    expect(second.status).toBe(409);
    expect((await second.json()).building).toBe(true);
    finish({ answer: "Ask what they compare it to.", hasAnswer: true, failed: false });
    expect((await first).status).toBe(200);
    expect(answerPrepQuestion).toHaveBeenCalledTimes(1);
    const key = prepQaRunKey("u1", S1, "How do I handle price?");
    expect(claims.calls).toEqual([["claim", key], ["claim", key], ["release", key]]);
  });

  it("another question is another run", async () => {
    vi.mocked(answerPrepQuestion).mockResolvedValue({ answer: "x", hasAnswer: true, failed: false } as never);
    await ask("How do I open?");
    await ask("How do I close?");
    expect(new Set(claims.calls.map((c) => c[1])).size).toBe(2);
  });

  it("the key holds ids and a hash, never the question, inside the 200-character limit", () => {
    const limit = Number(readFileSync("supabase/migrations/0567_once_claims.sql", "utf8").match(/length\(key\) between 1 and (\d+)/)?.[1]);
    const key = prepQaRunKey("22222222-2222-4222-8222-222222222222", S1, "x".repeat(1000));
    expect(key.length).toBeLessThanOrEqual(limit);
    expect(prepQaRunKey("u1", S1, "price objection")).not.toContain("price");
    expect(prepQaRunKey("u1", S1, " a ")).toBe(prepQaRunKey("u1", S1, "a"));
  });
});
