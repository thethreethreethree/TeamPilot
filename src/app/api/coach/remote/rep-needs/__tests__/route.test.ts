import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-ENAB-44 /rep-needs: per rep in the manager's tree, the rubric items they miss most over their newest scored calls,
 * read through the caller's client. A failed tree check is 503; a failed grade read is 500, never "no needs".
 */
const st = vi.hoisted(() => ({ manager: true, tree: ["r1", "r2"] as string[] | null, gradesFail: false, pitchCalls: [] as string[], people: null as string[] | null, open: 0, maxOpen: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => (st.tree === null ? null : ids.filter((i) => st.tree!.includes(i)))) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.range = async (from: number, to: number) => (st.people ? { data: st.people.slice(from, to + 1).map((id) => ({ id })), error: null } : { data: from > 0 ? [] : [{ id: "m1" }, { id: "r1" }, { id: "r2" }, { id: "x9" }], error: null });
      return q;
    },
  }),
}));
const PITCHES: Record<string, string[]> = { r1: ["p1", "p2", "p3"], r2: ["p4"] };
const GRADES = [
  ...["p1", "p2", "p3"].map((p, i) => ({ pitch_id: p, element_id: "close.ask", grade: i < 2 ? "missed" : "hit" })),
  ...["p1", "p2", "p3"].map((p) => ({ pitch_id: p, element_id: "intro.who", grade: "hit" })),
  { pitch_id: "p4", element_id: "close.ask", grade: "missed" },
];
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      let rep = "";
      let ids: string[] = [];
      q.select = () => q;
      q.order = () => q;
      q.eq = (col: string, v: string) => { if (col === "rep_id") rep = v; return q; };
      q.in = (col: string, v: string[]) => { if (col === "pitch_id") ids = v; return q; };
      q.limit = async () => { st.pitchCalls.push(`${table}:${rep}`); st.open++; st.maxOpen = Math.max(st.maxOpen, st.open); await new Promise((r) => setTimeout(r, 0)); st.open--; return { data: (PITCHES[rep] ?? []).map((id) => ({ id })), error: null }; };
      q.range = async (from: number) => (st.gradesFail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : GRADES.filter((g) => ids.includes(g.pitch_id)), error: null });
      return q;
    },
  }),
}));
import { GET } from "../route";
const get = () => GET(new Request("http://t/x") as never);
beforeEach(() => {
  st.manager = true;
  st.tree = ["r1", "r2"];
  st.gradesFail = false;
  st.pitchCalls = [];
  st.people = null;
  st.open = 0;
  st.maxOpen = 0;
});

describe("rep needs", () => {
  it("each tree rep's misses over their scored calls, through the caller's client; too few grades is no need", async () => {
    const j = await (await get()).json();
    expect(st.pitchCalls.sort()).toEqual(["pitch_scores_by_channel:r1", "pitch_scores_by_channel:r2"]);
    const r1 = j.reps.find((r: { repId: string }) => r.repId === "r1");
    expect(r1.needs).toHaveLength(1);
    expect(r1.needs[0]).toMatchObject({ elementId: "close.ask", misses: 2, graded: 3 });
    expect(j.reps.find((r: { repId: string }) => r.repId === "r2").needs).toEqual([]);
    expect(j.reps.map((r: { repId: string }) => r.repId)).not.toContain("x9");
  });
  it("past the rep limit reads the first 500, says how many of how many, and never has more than 10 reads open", async () => {
    st.people = Array.from({ length: 640 }, (_, i) => `rep${String(i).padStart(3, "0")}`);
    st.tree = st.people;
    const j = await (await get()).json();
    expect(j).toMatchObject({ truncated: true, readReps: 500, totalReps: 640 });
    expect(j.reps).toHaveLength(500);
    expect(st.pitchCalls).toHaveLength(500);
    expect(st.maxOpen).toBeLessThanOrEqual(10);
    expect(st.maxOpen).toBeGreaterThan(1);
  });
  it("refused: non-managers 403, a failed tree check 503, a failed grade read 500", async () => {
    st.gradesFail = true;
    expect((await get()).status).toBe(500);
    st.tree = null;
    expect((await get()).status).toBe(503);
    st.manager = false;
    expect((await get()).status).toBe(403);
  });
});
