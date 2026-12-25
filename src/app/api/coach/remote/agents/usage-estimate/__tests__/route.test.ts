import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** GET /api/coach/remote/agents/usage-estimate (C-COM-05): signed in; a bad trigger or action is refused; a failed read is a 500, never "uses nothing"; the route has no service role. */
const st = vi.hoisted(() => ({ ctx: { userId: "u1", companyId: "co1" } as unknown, use: new Map() as unknown, rate: { runs: 45, agents: 1, capped: false } as unknown, rateArgs: [] as unknown[], maker: { data: true, error: null } as { data: unknown; error: { message: string } | null } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const callerDb = { caller: true, rpc: vi.fn(async (fn: string) => (fn === "is_sales_coach_manager" ? st.maker : { data: null, error: { message: "unexpected rpc" } })) };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));
vi.mock("@/lib/coach/remote/engage/agentUsageRead", () => ({
  MATCH_CAP: 20,
  readEngineUse: vi.fn(async () => st.use),
  readTriggerRate: vi.fn(async (...a: unknown[]) => ((st.rateArgs = a), st.rate)),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async (trigger: unknown, actions: string) => {
  const r = await GET(new NextRequest(`http://x/api?trigger=${encodeURIComponent(typeof trigger === "string" ? trigger : JSON.stringify(trigger))}&actions=${actions}`));
  return { status: r.status, j: await r.json() };
};
beforeEach(() => { st.maker = { data: true, error: null }; st.ctx = { userId: "u1", companyId: "co1" }; st.use = new Map([["rss_deal_brief", { calls: 10, inputTokens: 30_000, outputTokens: 6_000 }]]); st.rate = { runs: 45, agents: 1, capped: false }; });

describe("agent usage estimate route", () => {
  it("signed in only; a trigger and known actions are required", async () => {
    st.ctx = null;
    expect((await get({ kind: "deal_created" }, "brief")).status).toBe(401);
    st.ctx = { userId: "u1", companyId: "co1" };
    expect((await get("not json", "brief")).status).toBe(400);
    expect((await get({ nokind: 1 }, "brief")).status).toBe(400);
    expect((await get({ kind: "deal_created" }, "brief,launch_rocket")).status).toBe(400);
  });

  it("answers per run and per month, the rate read through the caller's client", async () => {
    const { status, j } = await get({ kind: "deal_created" }, "brief,notify");
    expect(status).toBe(200);
    expect(j.estimate.perRun).toEqual({ calls: 1, tokens: 3_600 });
    expect(j.estimate.perMonth).toEqual({ calls: 15, tokens: 54_000 });
    expect(st.rateArgs[0]).toBe(callerDb);
    expect(st.rateArgs[1]).toEqual({ kind: "deal_created" });
    expect(j).not.toHaveProperty("estimate.price");
  });

  it("a failed read is a 500, never 'uses nothing'", async () => {
    st.use = null;
    expect(await get({ kind: "deal_created" }, "brief")).toEqual({ status: 500, j: { error: "Couldn't estimate what this agent would use." } });
    st.use = new Map();
    st.rate = null;
    expect((await get({ kind: "deal_created" }, "brief")).status).toBe(500);
  });

  // The engine figures are company AI use the AI usage page shows only to admins; only someone who can make an agent sees
  // them here, by the database's own answer (sweep 2026-12-25).
  it("someone who cannot make an agent gets 403 and nothing is read; a failed check is a 500, never an estimate", async () => {
    const { readEngineUse } = await import("@/lib/coach/remote/engage/agentUsageRead");
    (readEngineUse as unknown as ReturnType<typeof vi.fn>).mockClear();
    st.maker = { data: false, error: null };
    expect(await get({ kind: "deal_created" }, "brief")).toEqual({ status: 403, j: { error: "Only a manager or admin can make agents." } });
    st.maker = { data: null, error: { message: "db down" } };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get({ kind: "deal_created" }, "brief")).status).toBe(500);
    err.mockRestore();
    expect(readEngineUse).not.toHaveBeenCalled();
    expect(callerDb.rpc).toHaveBeenCalledWith("is_sales_coach_manager");
  });

  it("the route never uses the service role", () => {
    expect(readFileSync(join(__dirname, "..", "route.ts"), "utf8")).not.toMatch(/createAdminClient|supabase\/admin/);
  });
});
