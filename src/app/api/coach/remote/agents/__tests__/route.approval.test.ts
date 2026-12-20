import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0508 (C-AI-26): POST { decide, decision } records the owner's decision through their own client FIRST; a refused or
 * repeated decision runs nothing; decline runs nothing; approve runs approveRun once. POST { name, …, needs_approval }
 * saves it; GET returns the decisions on the waiting runs and the viewer, and a failed decisions read is a 500.
 */
const st = vi.hoisted(() => ({ decisionErr: null as { code?: string; message: string } | null, decisionsErr: false, inserts: [] as Array<{ table: string; row: Record<string, unknown> }>, approve: vi.fn(), prior: null as { decision: string; actor_id: string } | null, ran: [] as Array<{ id: number }>, approveResult: "ok" as "ok" | "failed", deal: { id: "d" } as { id: string } | null, dealErr: false, waiting: [] as Array<Record<string, unknown>>, approving: [] as Array<Record<string, unknown>> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ from: (t: string) => { const b: Record<string, unknown> = {}; for (const m of ["select", "eq", "limit"]) b[m] = () => b; b.then = (r: (v: unknown) => unknown) => r(t === "agent_runs" ? { data: st.ran, error: null } : { data: [], error: null }); return b; } })) }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgent: vi.fn(), approveRun: (...a: unknown[]) => (st.approve(...a), Promise.resolve(st.approveResult === "failed" ? "failed" : { ok: true, skipped: null, results: [{ kind: "todo", ok: true, detail: "Added the to-do." }] })) }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  let mode = "";
  for (const m of ["select", "is", "order", "limit"]) b[m] = () => b;
  b.eq = (c: string) => ((mode = c === "skipped" ? "waiting" : mode), b);
  b.in = (c: string) => ((mode = c === "approves_run" ? "approving" : mode), b);
  // The paged reads (review 2026-12-20): every waiting run, the decisions on them, the runs that carried one out.
  b.range = async (from: number) =>
    from > 0 ? { data: [], error: null }
    : table === "agent_run_decisions" ? { data: st.decisionsErr ? null : [{ id: 1, run_id: 7, decision: "approve", actor_id: "mgr", created_at: "x" }], error: st.decisionsErr ? { message: "boom" } : null }
    : table === "agent_runs" ? { data: mode === "waiting" ? st.waiting : mode === "approving" ? st.approving : [], error: null }
    : { data: [], error: null };
  b.then = (r: (v: unknown) => unknown) => r(table === "agent_run_decisions" ? { data: st.decisionsErr ? null : [{ run_id: 7, decision: "approve", actor_id: "mgr", created_at: "x" }], error: st.decisionsErr ? { message: "boom" } : null }
    : table === "agent_runs" ? { data: [{ id: 7, skipped: "Waiting for approval" }, { id: 8, skipped: null }], error: null } : { data: [], error: null });
  b.maybeSingle = async () =>
    table === "agents" ? { data: { id: "ag1", company_id: "co1", owner_id: "mgr", name: "A", trigger: { kind: "deal_stage", status: "won" }, actions: [] }, error: null }
    : table === "remote_prospects_current" ? { data: st.dealErr ? null : st.deal, error: st.dealErr ? { message: "boom" } : null }
    : { data: st.prior, error: null };
  b.insert = (row: Record<string, unknown>) => {
    st.inserts.push({ table, row });
    if (table === "agent_run_decisions") return Promise.resolve({ error: st.decisionErr });
    return { select: () => ({ single: async () => ({ data: { id: "ag1" }, error: null }) }) };
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.decisionErr = null;
  st.decisionsErr = false;
  st.inserts = [];
  st.approve.mockClear();
  st.prior = null;
  st.ran = [];
  st.approveResult = "ok";
  st.deal = { id: "d" };
  st.dealErr = false;
  st.waiting = [{ id: 7, agent_id: "ag1", skipped: "Waiting for approval", test: false }];
  st.approving = [];
});

describe("agents route: approval (0508)", () => {
  it("approve: the decision is recorded as the caller, then the run's actions run once", async () => {
    const r = await post({ decide: 7, decision: "approve" });
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([{ table: "agent_run_decisions", row: { company_id: "co1", run_id: 7, decision: "approve", actor_id: "mgr" } }]);
    expect(st.approve).toHaveBeenCalledTimes(1);
    expect(st.approve.mock.calls[0]!.slice(1)).toEqual(["co1", 7]);
  });
  it("decline records the decision and runs nothing", async () => {
    expect((await (await post({ decide: 7, decision: "decline" })).json()).declined).toBe(true);
    expect(st.approve).not.toHaveBeenCalled();
  });
  it("refused: not the owner (403), already decided (409), bad body (400) — nothing runs", async () => {
    st.decisionErr = { code: "42501", message: "rls" };
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(403);
    st.decisionErr = { code: "23505", message: "dupe" };
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(409);
    expect((await post({ decide: 7, decision: "maybe" })).status).toBe(400);
    expect(st.approve).not.toHaveBeenCalled();
  });
  it("approved before but never ran: the same owner approving again runs it; once it ran, or after a decline or another person, 409", async () => {
    st.approveResult = "failed";
    const first = await post({ decide: 7, decision: "approve" });
    expect(first.status).toBe(500);
    expect((await first.json()).error).toMatch(/Run it now/);
    st.approveResult = "ok";
    st.decisionErr = { code: "23505", message: "dupe" };
    st.prior = { decision: "approve", actor_id: "mgr" };
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(200);
    expect(st.approve).toHaveBeenCalledTimes(2);
    st.ran = [{ id: 9 }];
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(409);
    st.ran = [];
    st.prior = { decision: "decline", actor_id: "mgr" };
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(409);
    st.prior = { decision: "approve", actor_id: "someone-else" };
    expect((await post({ decide: 7, decision: "approve" })).status).toBe(409);
    st.prior = { decision: "approve", actor_id: "mgr" };
    expect((await post({ decide: 7, decision: "decline" })).status).toBe(409);
    expect(st.approve).toHaveBeenCalledTimes(2);
  });
  it("a new agent can ask for approval; without it nothing extra is sent", async () => {
    await post({ name: "Gate", trigger: { kind: "deal_created" }, actions: [{ kind: "brief" }], needs_approval: true });
    await post({ name: "Plain", trigger: { kind: "deal_created" }, actions: [{ kind: "brief" }] });
    const agents = st.inserts.filter((i) => i.table === "agents").map((i) => i.row);
    expect(agents[0]).toMatchObject({ needs_approval: true });
    expect(agents[1]).not.toHaveProperty("needs_approval");
  });
  it("GET returns decisions on waiting runs and the viewer; a failed decisions read is a 500", async () => {
    const j = await (await GET(new NextRequest("http://x/api"))).json();
    expect(j.decisions).toEqual([{ run_id: 7, decision: "approve", actor_id: "mgr", created_at: "x" }]);
    expect(j.viewerId).toBe("mgr");
    st.decisionsErr = true;
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("GET keeps every open waiting run, beyond the newest 100, and the run that carried out an approval (review 2026-12-20)", async () => {
    st.waiting = [
      { id: 7, agent_id: "ag1", skipped: "Waiting for approval", test: false }, // approved, carried out by run 12
      { id: 3, agent_id: "ag1", skipped: "Waiting for approval", test: false }, // old and undecided
    ];
    st.approving = [{ id: 12, agent_id: "ag1", skipped: null, test: false, approves_run: 7 }];
    const j = await (await GET(new NextRequest("http://x/api"))).json();
    expect(j.runs.map((r: { id: number }) => r.id)).toEqual([12, 8, 7, 3]);
  });
});

describe("agents route: a test run", () => {
  const AG = "11111111-1111-4111-8111-111111111111", DEAL = "22222222-2222-4222-8222-222222222222";
  it("runs only on a deal the caller can open: hidden from them is 404, a failed read is 500", async () => {
    const { runAgent } = await import("@/lib/coach/remote/engage/agents");
    vi.mocked(runAgent).mockClear();
    vi.mocked(runAgent).mockResolvedValue({ ok: true, skipped: null, results: [] });
    expect((await post({ test: AG, prospectId: DEAL })).status).toBe(200);
    expect(runAgent).toHaveBeenCalledTimes(1);
    st.deal = null;
    expect((await post({ test: AG, prospectId: DEAL })).status).toBe(404);
    st.dealErr = true;
    expect((await post({ test: AG, prospectId: DEAL })).status).toBe(500);
    expect(runAgent).toHaveBeenCalledTimes(1);
  });
});
