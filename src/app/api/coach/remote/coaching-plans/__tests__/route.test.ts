import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-ENAB-40 /coaching-plans (0509). GET reads plans, ends and grades as the caller (RLS decides who sees what) and
 * gives each plan with a rubric item its before-vs-since progress; a failed grade read is a 500, never "no change".
 * POST makes a plan only for a rep in the manager's tree (null → 503), with a real rubric item and due day, under the
 * open-plan cap; POST { end } ends a plan the caller can read, once.
 */
const REP = "11111111-1111-4111-8111-111111111111";
const PLAN = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({
  manager: true, tree: true as boolean | null, gradesFail: false, plans: [] as Array<Record<string, unknown>>, ends: [] as Array<Record<string, unknown>>,
  repPlans: [] as Array<{ id: string }>, inserts: [] as Array<{ table: string; row: Record<string, unknown> }>, endErr: null as { code: string; message: string } | null,
  capHit: false,
  before: ["missed", "missed", "missed", "hit"], since: ["hit", "hit", "hit"],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => st.tree) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const chain = (resolve: (f: Record<string, unknown>) => unknown) => {
  const f: Record<string, unknown> = {};
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in", "lt", "gte"]) b[m] = (col: string, v: unknown) => { if (m === "eq" || m === "in") f[col] = v; if (m === "lt" || m === "gte") f[`${m}:${col}`] = v; return b; };
  b.then = (r: (v: unknown) => unknown) => r(resolve(f));
  // Paged reads (review 2026-12-20) answer one window of what the read would return.
  b.range = async (a: number, z: number) => {
    const out = resolve(f) as { data: unknown[] | null; error: unknown };
    return { data: out.data ? out.data.slice(a, z + 1) : null, error: out.error };
  };
  b.maybeSingle = async () => {
    const out = resolve(f) as { data: unknown[] | null; error: unknown };
    return { data: out.data?.[0] ?? null, error: out.error };
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => chain((f) => {
      if (t === "coaching_plans") return { data: f.id ? st.plans.filter((p) => p.id === f.id) : st.plans, error: null };
      if (t === "coaching_plan_ends") return { data: st.ends, error: null };
      if (t === "pitch_scores_by_channel") return { data: (f["lt:created_at"] && !f["gte:created_at"] ? st.before : st.since).map((_, i) => ({ id: `${f["lt:created_at"] && !f["gte:created_at"] ? "b" : "s"}${i}` })), error: null };
      if (t === "pitch_score_elements") {
        if (st.gradesFail) return { data: null, error: { message: "boom" } };
        const ids = f.pitch_id as string[];
        return { data: ids.map((id) => ({ pitch_id: id, grade: (id[0] === "b" ? st.before : st.since)[Number(id.slice(1))] })), error: null };
      }
      return { data: [], error: null };
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const b = chain((f) => t === "profiles" ? { data: [{ id: REP, full_name: "Ana" }, { id: "m1", full_name: "Mo" }].filter((p) => !f.id || (Array.isArray(f.id) ? f.id.includes(p.id) : p.id === f.id)), error: null }
        : t === "coaching_plans" ? { data: st.repPlans, error: null } : t === "coaching_plan_ends" ? { data: [], error: null } : { data: [], error: null });
      b.insert = (row: Record<string, unknown>) => {
        st.inserts.push({ table: t, row });
        if (t === "coaching_plan_ends") return Promise.resolve({ error: st.endErr });
        return { select: () => ({ single: async () => ({ data: st.capHit ? null : { id: "new" }, error: st.capHit ? { code: "23514", message: "cap" } : null }) }) };
      };
      return b;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
beforeEach(() => {
  Object.assign(st, { manager: true, tree: true, gradesFail: false, ends: [], repPlans: [], inserts: [], endErr: null, before: ["missed", "missed", "missed", "hit"], since: ["hit", "hit", "hit"] });
  st.plans = [{ id: PLAN, rep_id: REP, author_id: "m1", goal: "Ask for the sale", element_id: "intro.who", due_on: due, created_at: "2026-12-01T00:00:00Z" }];
});

describe("coaching plans route", () => {
  it("GET: an old open plan is never pushed off by newer ended ones; older ended plans are counted (review 2026-12-20)", async () => {
    const newer = Array.from({ length: 250 }, (_, i) => ({ id: `e${i}`, rep_id: REP, author_id: "m1", goal: "g", element_id: null, due_on: due, created_at: `2026-12-${String(10 + (i % 9)).padStart(2, "0")}T00:00:00Z` }));
    st.plans = [...newer, st.plans[0]!];
    st.ends = newer.map((p) => ({ plan_id: p.id, created_at: "2026-12-19T00:00:00Z" }));
    const j = await (await GET(new NextRequest("http://x/api"))).json();
    expect(j.plans.some((p: { id: string }) => p.id === PLAN)).toBe(true);
    expect(j.plans).toHaveLength(201);
    expect(j.olderEnded).toBe(50);
  });
  it("GET: each plan with its names, label and before-vs-since progress", async () => {
    const j = await (await GET(new NextRequest("http://x/api"))).json();
    expect(j.plans[0]).toMatchObject({ repName: "Ana", authorName: "Mo", elementLabel: "Who and what", endedAt: null });
    expect(j.plans[0].progress).toMatchObject({ trend: "better", before: { graded: 4, misses: 3 }, since: { graded: 3, misses: 0 } });
  });
  it("GET: a failed grade read is a 500, never no change", async () => {
    st.gradesFail = true;
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("POST: a manager makes a plan for a rep in their tree", async () => {
    const r = await post({ repId: REP, goal: "  Ask for the sale  ", elementId: "intro.who", dueOn: due });
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([
      { table: "coaching_plans", row: { company_id: "co1", rep_id: REP, author_id: "m1", goal: "Ask for the sale", element_id: "intro.who", due_on: due } },
      { table: "manager_notifications", row: { company_id: "co1", recipient_id: REP, agent_id: "m1", session_id: null, type: "coaching_plan_set", payload: { plan_id: "new", goal: "Ask for the sale", agent_name: "Mo" } } },
    ]);
  });
  it("POST: a long goal is cut on the rep's bell, kept whole on the plan", async () => {
    const goal = "x".repeat(300);
    expect((await post({ repId: REP, goal, dueOn: due })).status).toBe(200);
    expect(st.inserts[0]!.row.goal).toBe(goal);
    expect((st.inserts[1]!.row.payload as { goal: string }).goal).toBe(`${"x".repeat(119)}…`);
  });
  it("POST: refused — not a manager, outside the tree, tree unchecked, a bad item, a past day, themselves, the open cap", async () => {
    const good = { repId: REP, goal: "Goal", dueOn: due };
    st.manager = false;
    expect((await post(good)).status).toBe(403);
    st.manager = true;
    st.tree = false;
    expect((await post(good)).status).toBe(403);
    st.tree = null;
    expect((await post(good)).status).toBe(503);
    st.tree = true;
    expect((await post({ ...good, elementId: "close.nope" })).status).toBe(400);
    expect((await post({ ...good, dueOn: "2020-01-01" })).status).toBe(400);
    expect((await post({ ...good, goal: "   " })).status).toBe(400);
    expect((await post({ ...good, repId: "m1" })).status).toBe(400);
    st.repPlans = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect((await post(good)).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("POST end: ends a plan the caller can read, once; an unseen plan is a 404", async () => {
    expect((await post({ end: PLAN })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "coaching_plan_ends", row: { company_id: "co1", plan_id: PLAN, ended_by: "m1" } }]);
    st.endErr = { code: "23505", message: "dupe" };
    expect((await post({ end: PLAN })).status).toBe(409);
    st.plans = [];
    expect((await post({ end: PLAN })).status).toBe(404);
  });
  it("POST create: the database's cap (0513) refusing a save made at the same moment is a 409, not a 500", async () => {
    st.capHit = true;
    expect((await post({ repId: REP, goal: "Goal", dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) })).status).toBe(409);
    st.capHit = false;
  });
  it("POST end: a coached manager can read their own plan but can't end it (403)", async () => {
    st.plans = [{ id: PLAN, rep_id: "m1" }];
    expect((await post({ end: PLAN })).status).toBe(403);
    expect(st.inserts).toEqual([]);
  });
});
