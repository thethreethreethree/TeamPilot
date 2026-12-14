import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/prospects/:pid — the deal's emails, messages and meetings logged by other tools (0438, F4.7):
 * returned newest first as {kind, at, source}, read pinned to the caller's company; a failed read is a 500, never
 * "nothing logged".
 */
const st = vi.hoisted(() => ({ answers: {} as Record<string, { data: unknown; error: { message: string } | null }>, eqs: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const answer = st.answers[table] ?? { data: [], error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "is", "neq", "order", "limit"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.maybeSingle = async () => answer;
      q.then = (res: (v: unknown) => unknown) => res(answer);
      q.range = (from: number) => (from === 0 ? q : { then: (res: (v: unknown) => unknown) => res({ data: [], error: null }) });
      return q;
    },
  }),
}));
import { GET } from "../route";
const PID = "11111111-1111-4111-8111-111111111111";
const call = () => GET(new Request(`http://x/api/coach/remote/prospects/${PID}`) as never, { params: Promise.resolve({ pid: PID }) });
beforeEach(() => {
  st.eqs = [];
  st.answers = {
    remote_prospects_current: { data: { id: PID, name: "Pat", account_id: null, rep_id: "rep-1" }, error: null },
    deal_activities: { data: [{ kind: "email_received", occurred_at: "2026-12-03T09:00:00Z", source: "HubSpot" }], error: null },
  };
});

describe("one deal · activities", () => {
  it("returns them as {kind, at, source}, read in the caller's company", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).activities).toEqual([{ kind: "email_received", at: "2026-12-03T09:00:00Z", source: "HubSpot" }]);
    expect(st.eqs).toContainEqual(["deal_activities", "company_id", "co1"]);
    expect(st.eqs).toContainEqual(["deal_activities", "prospect_id", PID]);
  });
  it("a failed read is a 500, not 'nothing logged'", async () => {
    st.answers.deal_activities = { data: null, error: { message: "boom" } };
    expect((await call()).status).toBe(500);
  });
});
