import { describe, it, expect, vi, beforeEach } from "vitest";
import { askPipelineRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-25): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : "won"),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("server-only", () => ({}));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

/**
 * POST /api/coach/remote/ask-pipeline: "mine" is the caller's own pipeline, "team" leaves it to RLS, a rep id is that
 * rep; anything else is refused before any AI call. A suppressed answer (guidance off) is said as suppressed.
 */
const REP = "00000000-0000-4000-8000-00000000000a";
const st = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, result: { ok: true, answer: "A", citations: [], prospects: [], capped: false } as Record<string, unknown> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/coach/remote/askPipeline", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/askPipeline")>()),
  askPipeline: vi.fn(async (a: Record<string, unknown>) => (st.calls.push(a), st.result)),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const ask = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/ask-pipeline", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  st.calls = [];
  st.result = { ok: true, answer: "A", citations: [], prospects: [], capped: false };
});

describe("ask across a pipeline", () => {
  it("mine is the caller, team is RLS's, a rep id is that rep", async () => {
    await ask({ question: "What's at risk?", scope: "mine" });
    await ask({ question: "What's at risk?", scope: "team" });
    await ask({ question: "What's at risk?", scope: REP });
    await ask({ question: "What's at risk?" });
    expect(st.calls.map((c) => c.repId)).toEqual(["u1", undefined, REP, "u1"]);
    expect(st.calls.every((c) => c.companyId === "co1")).toBe(true);
  });
  it("a bad scope or question is refused before any AI call", async () => {
    expect((await ask({ question: "What's at risk?", scope: "everyone" })).status).toBe(400);
    expect((await ask({ question: "hi", scope: "mine" })).status).toBe(400);
    expect((await ask({ question: "x".repeat(1001) })).status).toBe(400);
    expect(st.calls).toEqual([]);
  });
  it("only a real day is passed on as today", async () => {
    await ask({ question: "What's overdue?", today: "2026-12-16" });
    await ask({ question: "What's overdue?", today: "2026-02-30" });
    expect(st.calls.map((c) => c.today)).toEqual(["2026-12-16", undefined]);
  });
  it("a suppressed answer is said as suppressed; a refusal keeps its status", async () => {
    st.result = { ok: true, suppressed: true };
    expect(await (await ask({ question: "What's at risk?" })).json()).toEqual({ answer: null, suppressed: true });
    st.result = { ok: false, error: "No deals.", status: 404 };
    expect((await ask({ question: "What's at risk?" })).status).toBe(404);
  });
});

describe("ask-pipeline run claim (sweep 2026-12-25)", () => {
  const history = [{ question: "What's at risk?", answer: "Acme [P1]." }];
  it("allowed: holds the asker's key for the question, pipeline, day and thread, and gives it back", async () => {
    expect((await ask({ question: " What's at risk? ", scope: REP, today: "2026-12-16", history })).status).toBe(200);
    const key = askPipelineRunKey("u1", { question: "What's at risk?", repId: REP, today: "2026-12-16", history });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    await ask({ question: "What's at risk?", scope: "team" });
    expect(claims.calls[2]![1]).toBe(askPipelineRunKey("u1", { question: "What's at risk?", repId: null, today: null, history: [] }));
    await ask({ question: "What's at risk?" });
    expect(claims.calls[4]![1]).toBe(askPipelineRunKey("u1", { question: "What's at risk?", repId: "u1", today: null, history: [] }));
  });
  it("refused: the same question pressed again while it answers is a 409 busy answer, and nothing is paid for", async () => {
    const key = askPipelineRunKey("u1", { question: "What's at risk?", repId: "u1", today: null, history: [] });
    claims.held.add(key);
    const r = await ask({ question: "What's at risk?" });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.calls).toEqual([]);
    expect(claims.calls).toEqual([["claim", key]]);
  });
  it("a refusal before the run takes no claim", async () => {
    expect((await ask({ question: "What's at risk?", scope: "everyone" })).status).toBe(400);
    expect(claims.calls).toEqual([]);
  });
});
