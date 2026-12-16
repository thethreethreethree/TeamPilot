import { describe, it, expect, vi, beforeEach } from "vitest";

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
