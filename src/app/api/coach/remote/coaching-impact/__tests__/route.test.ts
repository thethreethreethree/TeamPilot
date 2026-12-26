import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-ENAB-47 /coaching-impact: managers only; deals, plans, ends, coached marks, patterns and names read as the caller;
 * ?team narrows; a failed read is a 500, never zeros.
 */
const st = vi.hoisted(() => ({ manager: true, deals: [] as unknown[] | null, marksFail: false, members: null as Set<string> | null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn(async () => ({ ok: true, members: st.members })) }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async () => st.deals) }));
const recent = new Date(Date.now() - 20 * 86_400_000).toISOString();
const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
const rows: Record<string, unknown[]> = {
  coaching_plans: [{ id: "p1", rep_id: "r1", created_at: new Date(Date.now() - 60 * 86_400_000).toISOString() }],
  coaching_plan_ends: [],
  pattern_events: [],
  patterns: [],
  profiles: [{ id: "r1", full_name: "Ana" }, { id: "r2", full_name: "Bo" }],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "in", "gte"]) b[m] = () => b;
      const out = () => (t === "pattern_events" && st.marksFail ? { data: null, error: { message: "boom" } } : { data: rows[t] ?? [], error: null });
      b.range = async (from: number) => (from > 0 ? { data: [], error: null } : out());
      b.then = (r: (v: unknown) => unknown) => r(out());
      return b;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = () => GET(new NextRequest("http://x/api"));
beforeEach(() => {
  Object.assign(st, { manager: true, marksFail: false, members: null });
  st.deals = [
    { repId: "r1", status: "won", closedAt: recent }, { repId: "r1", status: "lost", closedAt: recent },
    { repId: "r2", status: "won", closedAt: recent }, { repId: "r2", status: "won", closedAt: old }, { repId: "r2", status: "open", closedAt: null },
  ];
});

describe("coaching impact route", () => {
  it("splits each rep's deals closed this year by coached month, with names", async () => {
    const j = await (await get()).json();
    expect(j.reps.find((r: { repId: string }) => r.repId === "r1")).toMatchObject({ repName: "Ana", coached: { won: 1, lost: 1 }, notCoached: { won: 0, lost: 0 } });
    expect(j.reps.find((r: { repId: string }) => r.repId === "r2")).toMatchObject({ repName: "Bo", coached: { won: 0, lost: 0 }, notCoached: { won: 1, lost: 0 } });
  });
  it("?team narrows to its members", async () => {
    st.members = new Set(["r2"]);
    const j = await (await get()).json();
    expect(j.reps.map((r: { repId: string }) => r.repId)).toEqual(["r2"]);
  });
  it("managers only; a failed read is a 500", async () => {
    st.manager = false;
    expect((await get()).status).toBe(403);
    st.manager = true;
    st.deals = null;
    expect((await get()).status).toBe(500);
    st.deals = [];
    st.marksFail = true;
    expect((await get()).status).toBe(500);
  });
});
