import { describe, it, expect, vi, beforeEach } from "vitest";

/** C-ENAB-38 /training-impact: managers only; reads as the caller; per scenario completers before vs after; 500 on failure. */
const st = vi.hoisted(() => ({ manager: true, deals: [] as unknown[] | null, attemptsFail: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async () => st.deals) }));
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const rows: Record<string, unknown[]> = {
  training_attempts: [{ assignment_id: "as1", rep_id: "r1", passed: false, created_at: day(40) }, { assignment_id: "as1", rep_id: "r1", passed: true, created_at: day(30) }],
  training_assignments: [{ id: "as1", scenario_id: "sc1" }],
  training_scenarios: [{ id: "sc1", title: "Price objection" }],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "in"]) b[m] = () => b;
      b.range = async (from: number) => (t === "training_attempts" && st.attemptsFail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : rows[t] ?? [], error: null });
      return b;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = () => GET(new NextRequest("http://x/api"));
beforeEach(() => {
  Object.assign(st, { manager: true, attemptsFail: false });
  st.deals = [{ repId: "r1", status: "lost", closedAt: day(35) }, { repId: "r1", status: "won", closedAt: day(10) }, { repId: "r2", status: "won", closedAt: day(10) }];
});

describe("training impact route", () => {
  it("each scenario: its completers' deals before vs after the first pass", async () => {
    const j = await (await get()).json();
    expect(j.programs).toEqual([{ scenarioId: "sc1", title: "Price objection", reps: 1, before: { won: 0, lost: 1, rate: null }, after: { won: 1, lost: 0, rate: null } }]);
  });
  it("managers only; a failed read is a 500", async () => {
    st.manager = false;
    expect((await get()).status).toBe(403);
    st.manager = true;
    st.attemptsFail = true;
    expect((await get()).status).toBe(500);
    st.attemptsFail = false;
    st.deals = null;
    expect((await get()).status).toBe(500);
  });
});
