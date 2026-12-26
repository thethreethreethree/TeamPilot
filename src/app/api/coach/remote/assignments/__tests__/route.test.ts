import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/assignments — a manager's team view, narrowed to one manager's team with &of= (2026-12-06). */
const st = vi.hoisted(() => ({
  rows: [] as unknown[], inSizes: [] as Array<[string, number]>, failTable: "", one: null as unknown,
  attempts: [] as unknown[], noCriteria: false, criteriaFail: false,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "mgr1", companyId: "co1" }))));
vi.mock("@/lib/api/treeAccess", () => ({
  treeFilterReps: vi.fn(async (_r: unknown, ids: string[]) => ids), treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids),
  treeAllowsRepChecked: vi.fn(async () => true),
}));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn() }));
vi.mock("@/lib/supabase/paginate", async (orig) => ({
  ...(await orig<typeof import("@/lib/supabase/paginate")>()),
  fetchAllPagedResult: vi.fn(async () => ({ data: st.rows, error: null })),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      let cols = "";
      for (const m of ["eq", "order", "range", "limit"]) b[m] = () => b;
      b.select = (c: string) => {
        cols = c;
        return b;
      };
      b.in = (_c: string, v: unknown[]) => {
        st.inSizes.push([t, v.length]);
        return b;
      };
      b.then = (res: (v: unknown) => unknown) => {
        if (st.failTable === t) return res({ data: null, error: { message: "boom" } });
        // 0549 not yet applied: any read naming the criteria column fails the way PostgREST says it.
        if (t === "training_attempts" && st.criteriaFail && cols.includes("criteria")) return res({ data: null, error: { message: "boom" } });
        if (t === "training_attempts" && st.noCriteria && cols.includes("criteria"))
          return res({ data: null, error: { code: "42703", message: "column training_attempts.criteria does not exist" } });
        return res({ data: t === "training_attempts" ? st.attempts : [], error: null });
      };
      b.maybeSingle = async () => (st.failTable === t ? { data: null, error: { message: "boom" } } : { data: st.one, error: null });
      b.insert = async () => ({ error: null });
      return b;
    },
  }),
}));

import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { NextRequest } from "next/server";
import { GET, PATCH, POST } from "../route";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";

const get = (qs: string) => GET(new NextRequest(`http://x/api/coach/remote/assignments?${qs}`));
const row = (id: string, rep: string) => ({ id, scenario_id: "s1", rep_id: rep, assigned_by: "mgr1", due_at: "2026-12-01T00:00:00Z", created_at: "2026-11-20T00:00:00Z" });

beforeEach(() => {
  vi.clearAllMocks();
  st.rows = [row("a1", "repA"), row("a2", "repB")];
  st.inSizes = [];
  st.failTable = "";
  st.attempts = [];
  st.noCriteria = false;
  st.criteriaFail = false;
});

describe("assignments — one manager's team (&of=)", () => {
  it("narrows the team view to that manager's team", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: new Set(["repB"]) });
    const j = await (await get("team=1&of=11111111-1111-4111-8111-111111111111")).json();
    expect(j.assignments.map((a: { id: string }) => a.id)).toEqual(["a2"]);
    expect(vi.mocked(teamFromRequest).mock.calls[0]![4]).toBe("of");
  });
  it("without &of= the whole team view, as before", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    const j = await (await get("team=1")).json();
    expect(j.assignments.map((a: { id: string }) => a.id).sort()).toEqual(["a1", "a2"]);
  });
  it("a team the caller may not see is refused, never an empty list", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: false, status: 404, error: "Team not found." });
    expect((await get("team=1&of=x")).status).toBe(404);
  });
});

describe("assignments — the detail reads (2026-12-10)", () => {
  it("a failed attempts read is a 500, not assignments that look unattempted", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.failTable = "training_attempts";
    expect((await get("team=1")).status).toBe(500);
  });
  it("450 assignments: no request over 100 ids", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.rows = Array.from({ length: 450 }, (_, i) => row(`a${i}`, "repA"));
    expect((await get("team=1")).status).toBe(200);
    expect(Math.max(...st.inSizes.map(([, n]) => n))).toBeLessThanOrEqual(100);
  });
  it("a failed tree check is a 503, not a team with no assignments (review 2026-12-14)", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce(null);
    expect((await get("team=1")).status).toBe(503);
  });
});

describe("assignments — each attempt's item grades (0549)", () => {
  const attempt = (criteria: unknown) => ({ id: 1, assignment_id: "a1", score: 60, applied: true, passed: false, created_at: "2026-12-18T10:00:00Z", criteria });
  it("returns the grades an attempt kept, dropping anything malformed", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.attempts = [attempt([{ id: "deliv.tone", label: "Tone", grade: "hit" }, { id: "x", label: "Bad", grade: "great" }])];
    const j = await (await get("team=1")).json();
    const a1 = j.assignments.find((a: { id: string }) => a.id === "a1");
    expect(a1.attempts[0].criteria).toEqual([{ id: "deliv.tone", label: "Tone", grade: "hit" }]);
  });
  it("an attempt with no grades carries none", async () => {
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.attempts = [attempt(null)];
    const j = await (await get("team=1")).json();
    expect(j.assignments.find((a: { id: string }) => a.id === "a1").attempts[0]).not.toHaveProperty("criteria");
  });
  it("an attempts read that fails for another reason is a 500, never read again without the grades", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.criteriaFail = true;
    st.attempts = [attempt(null)];
    expect((await get("team=1")).status).toBe(500);
  });
  it("before 0549 is applied the attempts are still read, without grades", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(teamFromRequest).mockResolvedValue({ ok: true, members: null });
    st.noCriteria = true;
    st.attempts = [attempt(undefined)];
    const res = await get("team=1");
    expect(res.status).toBe(200);
    const a1 = (await res.json()).assignments.find((a: { id: string }) => a.id === "a1");
    expect(a1.attempts).toHaveLength(1);
    expect(a1.state).not.toBe("due");
  });
});

describe("PATCH a due date — the reporting tree (review 2026-12-14)", () => {
  const due = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const patch = () =>
    PATCH(new NextRequest("http://x/api/coach/remote/assignments", { method: "PATCH", body: JSON.stringify({ assignmentId: "a1", dueAt: due }) }));
  beforeEach(() => {
    st.one = { id: "a1", rep_id: "repA" };
  });
  it("a failed tree check is a 503, not 'Assignment not found'", async () => {
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce(null);
    expect((await patch()).status).toBe(503);
  });
  it("a rep outside the tree is still not found; one inside is changed", async () => {
    vi.mocked(treeFilterRepsChecked).mockResolvedValueOnce([]);
    expect((await patch()).status).toBe(404);
    expect((await patch()).status).toBe(200);
  });
});

describe("POST assign: a failed scenario read (review 2026-12-20)", () => {
  it("is a 500 to retry, never \"Scenario not found\"", async () => {
    st.failTable = "training_scenarios";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const due = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await POST(new NextRequest("http://x/api/coach/remote/assignments", { method: "POST", body: JSON.stringify({ scenarioId: "s1", repIds: ["repA"], dueAt: due }) }));
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/Couldn't check that scenario/);
    err.mockRestore();
  });
});
