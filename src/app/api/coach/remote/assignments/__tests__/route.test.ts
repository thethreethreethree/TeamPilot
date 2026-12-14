import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/assignments — a manager's team view, narrowed to one manager's team with &of= (2026-12-06). */
const st = vi.hoisted(() => ({ rows: [] as unknown[], inSizes: [] as Array<[string, number]>, failTable: "", one: null as unknown }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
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
      for (const m of ["select", "eq", "order", "range"]) b[m] = () => b;
      b.in = (_c: string, v: unknown[]) => {
        st.inSizes.push([t, v.length]);
        return b;
      };
      b.then = (res: (v: unknown) => unknown) => res(st.failTable === t ? { data: null, error: { message: "boom" } } : { data: [], error: null });
      b.maybeSingle = async () => ({ data: st.one, error: null });
      b.insert = async () => ({ error: null });
      return b;
    },
  }),
}));

import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { NextRequest } from "next/server";
import { GET, PATCH } from "../route";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";

const get = (qs: string) => GET(new NextRequest(`http://x/api/coach/remote/assignments?${qs}`));
const row = (id: string, rep: string) => ({ id, scenario_id: "s1", rep_id: rep, assigned_by: "mgr1", due_at: "2026-12-01T00:00:00Z", created_at: "2026-11-20T00:00:00Z" });

beforeEach(() => {
  vi.clearAllMocks();
  st.rows = [row("a1", "repA"), row("a2", "repB")];
  st.inSizes = [];
  st.failTable = "";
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
