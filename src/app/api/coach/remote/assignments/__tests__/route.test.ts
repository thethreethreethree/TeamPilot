import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/assignments — a manager's team view, narrowed to one manager's team with &of= (2026-12-06). */
const st = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/treeAccess", () => ({
  treeFilterReps: vi.fn(async (_r: unknown, ids: string[]) => ids),
  treeAllowsRepChecked: vi.fn(async () => true),
}));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn() }));
vi.mock("@/lib/supabase/paginate", () => ({ fetchAllPagedResult: vi.fn(async () => ({ data: st.rows, error: null })) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "range"]) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      return b;
    },
  }),
}));

import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { NextRequest } from "next/server";
import { GET } from "../route";

const get = (qs: string) => GET(new NextRequest(`http://x/api/coach/remote/assignments?${qs}`));
const row = (id: string, rep: string) => ({ id, scenario_id: "s1", rep_id: rep, assigned_by: "mgr1", due_at: "2026-12-01T00:00:00Z", created_at: "2026-11-20T00:00:00Z" });

beforeEach(() => {
  vi.clearAllMocks();
  st.rows = [row("a1", "repA"), row("a2", "repB")];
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
