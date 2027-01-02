import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Cross-exam round 73 (F6): an on-demand agent run over calls that were erased said "no transcript yet, upload the
 * recording", and an erased call can't take an upload. Erased calls are left out, as the Ask box leaves them out; with
 * every call erased, nothing is paid for and it says why.
 */
const st = vi.hoisted(() => ({ erased: new Set<string>() as Set<string> | null, asked: [] as Array<{ sessionIds: string[] }>, keys: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => (st.keys.push(a.key), run("won")) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1", isAdmin: false })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/erasedRefusal", async (orig) => ({ ...(await orig<object>()), erasedAmong: vi.fn(async () => st.erased) }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: vi.fn(async (a: { sessionIds: string[] }) => (st.asked.push(a), { ok: true, chatId: null, answer: "A.", citations: [], suppressed: false })) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: { id: A1, instruction: "List the risks." }, error: null });
      return q;
    },
  }),
}));
const A1 = "00000000-0000-4000-8000-0000000000a1";
const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000002";
import { POST } from "../route";
import { agentRunKey } from "@/lib/coach/remote/askRunKey";
const run = (sessionIds: string[]) => POST(new NextRequest("http://x/api/coach/remote/on-demand-agents", { method: "POST", body: JSON.stringify({ run: A1, sessionIds }), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.erased = new Set();
  st.asked = [];
  st.keys = [];
});

describe("cross-exam round 73: an on-demand agent over erased calls", () => {
  it("leaves an erased call out and asks about the rest, under a claim for the calls it reads", async () => {
    st.erased = new Set([S1]);
    const res = await run([S1, S2]);
    expect(res.status).toBe(200);
    expect(st.asked[0]!.sessionIds).toEqual([S2]);
    expect(st.keys[0]).toBe(agentRunKey("u1", A1, [S2]));
  });
  it("with every call erased, says so and pays for nothing", async () => {
    st.erased = new Set([S1]);
    const res = await run([S1]);
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "This call was erased at a customer's request, so there's nothing left in it to ask about.", erased: true });
    expect(st.asked).toEqual([]);
  });
  it("a failed erased check asks about every call, as before", async () => {
    st.erased = null;
    const res = await run([S1, S2]);
    expect(res.status).toBe(200);
    expect(st.asked[0]!.sessionIds).toEqual([S1, S2]);
  });
});
