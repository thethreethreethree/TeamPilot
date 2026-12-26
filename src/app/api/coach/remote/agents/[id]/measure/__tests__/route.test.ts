import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * GET /api/coach/remote/agents/:id/measure (C-PLAT-07). Pinned: managers only; a bad id or an agent the caller can't see
 * is not found; every read goes through the caller's own client (no service role, no call read); the counts come from
 * the runs' own refs; a failed read is a 500, never zero; a period with more runs than the cap says so.
 */
type Row = Record<string, unknown>;
const st = vi.hoisted(() => ({
  mgr: { userId: "m1", companyId: "co1" } as unknown,
  agent: { id: "a" } as unknown,
  runs: [] as Row[],
  tables: {} as Record<string, Row[]>,
  failTable: "",
  read: [] as string[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => st.mgr)));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const callerDb = {
  from: (t: string) => {
    st.read.push(t);
    const f: Array<[string, unknown]> = [];
    let rng: [number, number] | null = null;
    const out = () => {
      if (st.failTable === t) return { data: null, error: { message: "boom" } };
      if (t === "agents") return { data: st.agent, error: null };
      if (t === "agent_runs") return { data: st.runs.slice(rng![0], rng![1] + 1), error: null };
      const rows = (st.tables[t] ?? []).filter((r) => f.every(([c, v]) => (Array.isArray(v) ? v.map(String).includes(String(r[c])) : r[c] === v)));
      return { data: rows, error: null };
    };
    const b: Record<string, unknown> = {};
    for (const k of ["select", "gte", "order"]) b[k] = () => b;
    b.eq = (c: string, v: unknown) => (t === "agent_runs" ? b : (f.push([c, v]), b));
    b.in = (c: string, v: unknown[]) => (f.push([c, v]), b);
    b.maybeSingle = async () => out();
    b.range = async (a: number, z: number) => ((rng = [a, z]), out());
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { NextRequest } from "next/server";
import { GET } from "../route";
const ID = "11111111-1111-4111-8111-111111111111";
const get = async (q = "", id = ID) => { const r = await GET(new NextRequest(`http://x/api${q}`), { params: Promise.resolve({ id }) }); return { status: r.status, j: await r.json() }; };

beforeEach(() => {
  st.mgr = { userId: "m1", companyId: "co1" };
  st.agent = { id: ID };
  st.runs = [];
  st.tables = {};
  st.failTable = "";
  st.read = [];
});

describe("agent measure route", () => {
  it("managers only; a bad id, a bad period or an unseen agent is refused", async () => {
    st.mgr = null;
    expect((await get()).status).toBe(403);
    st.mgr = { userId: "m1", companyId: "co1" };
    expect((await get("", "x")).status).toBe(404);
    expect((await get("?days=7")).status).toBe(400);
    st.agent = null;
    expect(await get()).toEqual({ status: 404, j: { error: "Agent not found." } });
  });

  it("counts from the runs' refs, through the caller's own client, reading no call", async () => {
    st.runs = [{ id: 2, prospect_id: "d1", test: false, ok: true, skipped: null, approves_run: null, results: [{ kind: "todo", ok: true, ref: "t1" }, { kind: "brief", ok: true, detail: "Wrote the deal brief.", ref: "5" }] }];
    st.tables = {
      tasks: [{ id: "t1", status: "Completed" }],
      deal_briefs: [{ id: 5, brief: { next: [{ text: "a" }, { text: "b" }] } }],
      deal_step_decisions: [{ id: 1, brief_id: 5, step: 1, decision: "declined", task_id: null, actor_id: "u", created_at: "t" }],
      remote_prospects_current: [{ id: "d1", status: "lost" }],
    };
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.j.capped).toBe(false);
    expect(r.j.measure.todos).toMatchObject({ added: 1, completed: 1 });
    expect(r.j.measure.steps).toMatchObject({ suggested: 2, notDoing: 1, undecided: 1 });
    expect(r.j.measure.deals).toEqual({ actedOn: 1, won: 0, lost: 1, open: 0, notVisible: 0 });
    expect(st.read.some((t) => /coaching_|transcript|session/.test(t))).toBe(false);
    const src = readFileSync(join(process.cwd(), "src/app/api/coach/remote/agents/[id]/measure/route.ts"), "utf8");
    expect(src).not.toMatch(/createAdminClient|supabase\/admin/);
  });

  it("a failed read is a 500, never zero", async () => {
    st.runs = [{ id: 2, prospect_id: "d1", test: false, ok: true, skipped: null, approves_run: null, results: [{ kind: "todo", ok: true, ref: "t1" }] }];
    st.failTable = "tasks";
    expect((await get()).status).toBe(500);
    st.failTable = "agent_runs";
    expect((await get()).status).toBe(500);
  });

  it("more runs than the cap: counts the newest and says it stopped", async () => {
    st.runs = Array.from({ length: 5_003 }, (_, i) => ({ id: 6000 - i, prospect_id: null, test: false, ok: true, skipped: "Already done by another run.", approves_run: null, results: [] }));
    const r = await get();
    expect(r.j.capped).toBe(true);
    expect(r.j.measure.runs.total).toBe(5_000);
  });
});
