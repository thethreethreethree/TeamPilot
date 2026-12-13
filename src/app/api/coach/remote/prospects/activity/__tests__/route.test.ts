import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /prospects/activity (C-DEAL-06). Pinned: the caller's own client (a call they can't open — not returned by RLS —
 *  doesn't count); the pipeline scope as /prospects; recent items only (a gte bound is asked); a failed read is a 500. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const st = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, fail: null as string | null, gte: [] as string[], scope: [] as unknown[] }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "order", "eq"]) q[m] = () => q;
      q.gte = (c: string) => (st.gte.push(`${t}.${c}`), q);
      q.range = async (from: number) => (st.fail === t ? { data: null, error: { message: "boom" } } : from > 0 ? { data: [], error: null } : { data: st.tables[t] ?? [], error: null });
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async (_db: unknown, rep: unknown) => (st.scope.push(rep), [{ id: "d1" }, { id: "d2" }])) }));
import { GET } from "../route";
const get = (q = "") => GET(new Request(`http://t/x${q}`) as never);
const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();

beforeEach(() => {
  st.fail = null;
  st.gte = [];
  st.scope = [];
  st.tables = {
    remote_prospect_calls: [{ id: 1, prospect_id: "d1", session_id: "s1" }, { id: 2, prospect_id: "d1", session_id: "s-hidden" }],
    coaching_sessions: [{ id: "s1", started_at: recent }],
    deal_activities: [{ id: 1, prospect_id: "d2", kind: "meeting_held", occurred_at: recent }],
  };
});

describe("GET /prospects/activity", () => {
  it("counts only calls the caller may open, and logged activity, per week", async () => {
    const body = await (await get()).json();
    expect(body.weeks).toBe(8);
    expect(body.activity.d1[0]).toEqual({ calls: 1, emails: 0, meetings: 0 });
    expect(body.activity.d2[0]).toEqual({ calls: 0, emails: 0, meetings: 1 });
    expect(st.gte.sort()).toEqual(["coaching_sessions.started_at", "deal_activities.occurred_at"]);
    expect(st.scope).toEqual(["rep1"]);
  });
  it("the team scope; an unknown rep is refused; a failed read is a 500", async () => {
    await get("?repId=team");
    expect(st.scope).toEqual([undefined]);
    expect((await get("?repId=nope")).status).toBe(400);
    st.fail = "deal_activities";
    expect((await get()).status).toBe(500);
  });
});
