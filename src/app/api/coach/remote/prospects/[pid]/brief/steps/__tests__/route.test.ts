import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * R20a: a decision on a next step of the deal's CURRENT brief, written through the caller's client after the rule
 * (allowedStep) and the brief's identity are checked. Refused: a replaced brief, a step not in it, a decision the step's
 * state forbids, an "added" with no to-do, RLS refusing. A failed read stops before writing.
 */
const st = vi.hoisted(() => ({
  deal: { id: "p", company_id: "co1" } as unknown,
  brief: { id: 7, basis: "b", brief: { standing: "", happened: [], risks: [], next: [{ text: "Send pricing", cites: [] }, { text: "Book CFO", cites: [] }] }, createdAt: "x" } as unknown,
  steps: {} as unknown,
  insertErr: null as unknown,
  inserts: [] as unknown[],
  calls: { calls: [], linked: 1 } as unknown,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
const db = {
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: st.deal, error: null });
    q.insert = async (row: unknown) => (st.inserts.push([t, row]), { error: st.insertErr });
    return q;
  },
};
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => db }));
vi.mock("@/lib/coach/remote/revenue/dealDryRun", () => ({ currentDealBrief: vi.fn(async () => st.brief) }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.calls) }));
vi.mock("@/lib/coach/remote/revenue/dealSteps", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/revenue/dealSteps")>()), readStepDecisions: vi.fn(async () => st.steps) }));
import { GET, POST } from "../route";
const PID = "11111111-1111-4111-8111-111111111111";
const TASK = "22222222-2222-4222-8222-222222222222";
const post = (body: unknown) => POST(new NextRequest("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ pid: PID }) });
beforeEach(() => {
  Object.assign(st, { deal: { id: PID, company_id: "co1" }, steps: {}, insertErr: null, inserts: [], calls: { calls: [], linked: 1 } });
  st.brief = { id: 7, basis: "b", brief: { standing: "", happened: [], risks: [], next: [{ text: "Send pricing", cites: [] }, { text: "Book CFO", cites: [] }] }, createdAt: "x" };
});

describe("brief step decisions route", () => {
  it("allowed: added (with its to-do), declined, and reopened after a decline — written as the caller", async () => {
    expect((await post({ briefId: 7, step: 0, decision: "added", taskId: TASK })).status).toBe(200);
    expect(st.inserts[0]).toEqual(["deal_step_decisions", { company_id: "co1", prospect_id: PID, brief_id: 7, step: 0, decision: "added", task_id: TASK, actor_id: "u1" }]);
    expect((await post({ briefId: 7, step: 1, decision: "declined" })).status).toBe(200);
    expect((st.inserts[1] as [string, { task_id: unknown }])[1].task_id).toBeNull();
    st.steps = { 1: { state: "declined", taskId: null, actorId: "u1", at: "x" } };
    expect((await post({ briefId: 7, step: 1, decision: "reopened" })).status).toBe(200);
  });
  it("refused: a decision the step's state forbids (409, nothing written)", async () => {
    st.steps = { 0: { state: "added", taskId: TASK, actorId: "u1", at: "x" } };
    const r = await post({ briefId: 7, step: 0, decision: "declined" });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/already a to-do/);
    st.steps = { 1: { state: "declined", taskId: null, actorId: "u1", at: "x" } };
    expect((await post({ briefId: 7, step: 1, decision: "added", taskId: TASK })).status).toBe(409);
    st.steps = {};
    expect((await post({ briefId: 7, step: 0, decision: "reopened" })).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("refused: a replaced brief, a step not in it, 'added' without a to-do, a deal not visible", async () => {
    const replaced = await post({ briefId: 6, step: 0, decision: "declined" });
    expect(replaced.status).toBe(409);
    expect(await replaced.json()).toEqual({ error: "A newer brief replaced this one.", replaced: true });
    st.brief = null;
    expect((await post({ briefId: 7, step: 0, decision: "declined" })).status).toBe(409);
    st.brief = { id: 7, basis: "b", brief: { standing: "", happened: [], risks: [], next: [{ text: "x", cites: [] }] }, createdAt: "x" };
    expect((await post({ briefId: 7, step: 1, decision: "declined" })).status).toBe(400);
    expect((await post({ briefId: 7, step: 0, decision: "added" })).status).toBe(400);
    st.deal = null;
    expect((await post({ briefId: 7, step: 0, decision: "declined" })).status).toBe(404);
    expect(st.inserts).toEqual([]);
  });
  it("RLS refusing is 403, said; failed reads stop before writing", async () => {
    st.insertErr = { code: "42501", message: "new row violates row-level security policy" };
    expect((await post({ briefId: 7, step: 0, decision: "added", taskId: TASK })).status).toBe(403);
    st.insertErr = null;
    st.inserts = [];
    st.steps = "failed";
    expect((await post({ briefId: 7, step: 0, decision: "declined" })).status).toBe(500);
    st.steps = {};
    st.brief = "failed";
    expect((await post({ briefId: 7, step: 0, decision: "declined" })).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  // Review fix: the panel checks a step is still open right before it creates a to-do.
  it("GET gives the current brief's step states; another brief, a bad id or a failed read is not an answer", async () => {
    const get = (q: string) => GET(new NextRequest(`http://x/api${q}`), { params: Promise.resolve({ pid: PID }) });
    st.steps = { 0: { state: "added", taskId: TASK, actorId: "u2", at: "x" } };
    const r = await get("?briefId=7");
    expect(r.status).toBe(200);
    expect((await r.json()).steps[0].state).toBe("added");
    const other = await get("?briefId=8");
    expect(other.status).toBe(409);
    expect((await other.json()).replaced).toBe(true);
    expect((await get("?briefId=abc")).status).toBe(404);
    st.steps = "failed";
    expect((await get("?briefId=7")).status).toBe(500);
    st.steps = {};
    st.calls = "failed";
    expect((await get("?briefId=7")).status).toBe(500);
  });
});
