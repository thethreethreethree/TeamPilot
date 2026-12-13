import { describe, it, expect, vi, beforeEach } from "vitest";

/** /engage/winning-emails (C-ENG-48): read as the caller; won deals asked by status; a failed read is a 500; signed out 401. */
const st = vi.hoisted(() => ({ fail: null as string | null, auth: { userId: "a", companyId: "co1" } as unknown, eqs: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const email = { kind: "email", delay: { amount: 0, unit: "hours" }, title: "Recap", body: "Thanks" };
const ens = Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, flow_id: "f1", prospect_id: `d${i}` }));
const data: Record<string, unknown[]> = {
  engage_enrolments: ens,
  engage_activities: ens.map((e, i) => ({ id: i, enrolment_id: e.id, step_index: 0, action: "complete_step", created_at: "2026-11-01T10:00:00Z" })),
  engage_flows: [{ id: "f1", name: "After the call", steps: [email] }],
  remote_prospects_current: [{ id: "d0" }, { id: "d1" }],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "gte", "in"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([t, c, v]), q);
      q.range = async (from: number) => (st.fail === t ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : data[t], error: null });
      q.then = (r: (v: unknown) => unknown) => r(st.fail === t ? { data: null, error: { message: "boom" } } : { data: data[t], error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = () => GET(new NextRequest("http://x/api"));
beforeEach(() => {
  st.fail = null;
  st.auth = { userId: "a", companyId: "co1" };
  st.eqs = [];
});

describe("winning emails route", () => {
  it("ranks the caller's flow emails by the deals won after them", async () => {
    const j = await (await get()).json();
    expect(j.emails).toEqual([{ flowId: "f1", flowName: "After the call", stepIndex: 0, title: "Recap", body: "Thanks", sent: 10, replied: 0, won: 2 }]);
    expect(st.eqs).toContainEqual(["remote_prospects_current", "status", "won"]);
    expect(j.minSent).toBe(10);
  });
  it("a failed read is a 500; signed out is a 401", async () => {
    st.fail = "remote_prospects_current";
    expect((await get()).status).toBe(500);
    st.fail = null;
    st.auth = null;
    expect((await get()).status).toBe(401);
  });
});
