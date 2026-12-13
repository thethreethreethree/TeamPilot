import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /accounts/activity-by-tier (C-DASH-16). Pinned: the caller's own client (a call they can't open doesn't count);
 *  the accounts list's scope; deals off any account are left out; a failed read is a 500; signed out is a 401. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "rep1", companyId: "co1" } as unknown }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const st = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, fail: null as string | null, scope: [] as unknown[], asked: [] as string[][] }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "gte"]) q[m] = () => q;
      q.in = (_c: string, ids: string[]) => (t === "remote_prospect_calls" && st.asked.push(ids), q);
      q.range = async (from: number) => (st.fail === t ? { data: null, error: { message: "boom" } } : from > 0 ? { data: [], error: null } : { data: st.tables[t] ?? [], error: null });
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({
  listProspects: vi.fn(async (_db: unknown, rep: unknown) => (st.scope.push(rep), [
    { id: "d1", accountId: "A", status: "open", amount: 900 },
    { id: "d2", accountId: "B", status: "won", amount: 100 },
    { id: "d3", accountId: null, status: "open", amount: 5000 },
  ])),
}));
import { GET } from "../route";
const get = (q = "") => GET(new Request(`http://t/x${q}`) as never);
const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();

beforeEach(() => {
  auth.ctx = { userId: "rep1", companyId: "co1" };
  st.fail = null;
  st.scope = [];
  st.asked = [];
  st.tables = {
    remote_prospect_calls: [{ id: 1, prospect_id: "d1", session_id: "s1" }, { id: 2, prospect_id: "d1", session_id: "s-hidden" }],
    coaching_sessions: [{ id: "s1", started_at: recent }],
    deal_activities: [{ id: 1, prospect_id: "d2", kind: "email_received", occurred_at: recent }],
  };
});

describe("GET /accounts/activity-by-tier", () => {
  it("counts activity per tier from calls the caller may open and logged activity", async () => {
    const body = await (await get()).json();
    expect(body.days).toBe(90);
    expect(body.tiers[0]).toEqual({ tier: 1, accounts: 1, quiet: 0, calls: 1, emails: 0, meetings: 0 });
    expect(body.tiers[1]).toEqual({ tier: 2, accounts: 1, quiet: 0, calls: 0, emails: 1, meetings: 0 });
    expect(st.scope).toEqual(["rep1"]);
    expect(st.asked.flat()).toEqual(["d1", "d2"]);
  });
  it("the team scope; an unknown scope is refused; a failed read is a 500; signed out is a 401", async () => {
    await get("?scope=team");
    expect(st.scope).toEqual([undefined]);
    expect((await get("?scope=nope")).status).toBe(400);
    st.fail = "coaching_sessions";
    expect((await get()).status).toBe(500);
    auth.ctx = null;
    expect((await get()).status).toBe(401);
  });
});
