import { describe, it, expect, vi, beforeEach } from "vitest";
import { agentDraftRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-26): the real withAiRunClaim over a stand-in once_claims store.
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
 * POST /api/coach/remote/agents/draft (C-AI-18). Pinned: managers and admins only; a 10-1000 character description;
 * the lists come through the caller's own client and only flows this manager may use are offered; AI off (the call's
 * own verdict) is a 409; an unusable proposal is a 422; a draft is returned and nothing is written.
 */
const st = vi.hoisted(() => ({
  manager: true,
  result: { text: "", suppressed: false, provider: "deepseek", model: "m" },
  prompts: [] as string[],
  inserts: 0,
  flows: [] as unknown[],
  ors: [] as string[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "mgr1", companyId: "co1" } : null))));
vi.mock("@/lib/claude", () => ({ agentDraftCoach: vi.fn(async (a: { userMessage: string }) => (st.prompts.push(a.userMessage), st.result)) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "order"]) q[m] = () => q;
      q.or = (f: string) => (st.ors.push(f), q);
      // Flows are read in pages (review 2026-12-20).
      q.range = async (from: number, to: number) => ({ data: t === "engage_flows" ? st.flows.slice(from, to + 1) : [], error: null });
      q.insert = () => (st.inserts++, Promise.resolve({ error: null }));
      q.limit = async () => ({
        data: t === "keyword_trackers" ? [{ id: "11111111-1111-4111-8111-111111111111", name: "Competitor" }] : t === "engage_flows" ? st.flows : [{ id: "r1", full_name: "Dana" }, { id: "r2", full_name: null }],
        error: null,
      });
      return q;
    },
  }),
}));
import { POST } from "../route";
const post = (b: unknown) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify(b) }) as never);
const flow = (id: string, name: string, extra: Record<string, unknown>) => ({ id, name, company_id: "co1", owner_id: "mgr1", is_company: false, retired_at: null, ...extra });

beforeEach(() => {
  st.manager = true;
  st.prompts = [];
  st.inserts = 0;
  st.ors = [];
  st.flows = [flow("f-company", "Company flow", { is_company: true, owner_id: "someone" }), flow("f-mine", "My flow", {}), flow("f-theirs", "Their flow", { owner_id: "other" })];
  st.result = { text: JSON.stringify({ name: "Alert", trigger: { kind: "tracker_heard", tracker: "T1" }, actions: [{ kind: "notify", to: "owner" }] }), suppressed: false, provider: "deepseek", model: "m" };
});

describe("agent draft", () => {
  it("managers and admins only; a description of 10 to 1000 characters", async () => {
    st.manager = false;
    expect((await post({ description: "notify me when a deal is won" })).status).toBe(403);
    st.manager = true;
    expect((await post({ description: "short" })).status).toBe(400);
    expect((await post({ description: "x".repeat(1001) })).status).toBe(400);
    expect(st.prompts).toEqual([]);
  });
  it("offers only the flows this manager may use, numbered; named reps only; returns the draft, writes nothing", async () => {
    const r = await post({ description: "When a competitor is mentioned, tell me." });
    expect(r.status).toBe(200);
    expect((await r.json()).draft).toEqual({ name: "Alert", trigger: { kind: "tracker_heard", tracker_id: "11111111-1111-4111-8111-111111111111" }, actions: [{ kind: "notify", to: "owner" }], dropped: 0, repsMissing: 0 });
    expect(st.prompts[0]).toContain("Flows:\nF1: Company flow\nF2: My flow\n\nReps:\nR1: Dana\n\n");
    expect(st.prompts[0]).not.toContain("Their flow");
    expect(st.inserts).toBe(0);
  });
  it("AI off is a 409 that says so; an unusable proposal is a 422", async () => {
    st.result = { ...st.result, suppressed: true };
    const off = await post({ description: "When a competitor is mentioned, tell me." });
    expect(off.status).toBe(409);
    expect((await off.json()).error).toMatch(/AI is off/);
    st.result = { ...st.result, suppressed: false, text: JSON.stringify({ trigger: { kind: "deal_stage" }, actions: [{ kind: "brief" }] }) };
    expect((await post({ description: "When a competitor is mentioned, tell me." })).status).toBe(422);
  });
  it("asks only for company flows and the manager's own, and reads past the old 200 (review 2026-12-20)", async () => {
    st.flows = [...Array.from({ length: 1200 }, (_, i) => flow(`f${i}`, `Mine ${i}`, {})), flow("f-old-company", "Onboarding", { is_company: true, owner_id: "someone" })];
    expect((await post({ description: "add them to the onboarding flow when a deal is won" })).status).toBe(200);
    expect(st.ors.length).toBeGreaterThan(1); // more than one page
    expect(new Set(st.ors)).toEqual(new Set(["is_company.eq.true,owner_id.eq.mgr1"]));
    expect(st.prompts[0]).toContain("Onboarding");
  });
});

describe("agent draft run claim (sweep 2026-12-26)", () => {
  const WORDS = "When a competitor is mentioned, tell me.";
  it("holds the manager's key for the words while the draft is written, and gives it back", async () => {
    expect((await post({ description: `  ${WORDS} ` })).status).toBe(200);
    const key = agentDraftRunKey("mgr1", WORDS);
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
  });
  it("the same words pressed again while the first is written: 409 busy, and the AI is asked once", async () => {
    expect((await post({ description: WORDS })).status).toBe(200);
    claims.held.add(agentDraftRunKey("mgr1", WORDS));
    const r = await post({ description: WORDS });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.prompts).toHaveLength(1);
  });
  it("a refusal before the run takes no claim; a failed run gives it back", async () => {
    expect((await post({ description: "short" })).status).toBe(400);
    expect(claims.calls).toEqual([]);
    const { agentDraftCoach } = await import("@/lib/claude");
    vi.mocked(agentDraftCoach).mockRejectedValueOnce(new Error("model down"));
    await expect(post({ description: WORDS })).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
  });
});
