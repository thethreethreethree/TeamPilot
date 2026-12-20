import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/stats/steps (RSS Phase 20c; Gong F26.9). Pinned: per-step counts of what the caller can see,
 * each count with its people and their deal; reads go through the caller's client; a missing flow is 404; a failed read
 * is a 500, never zeros.
 */
const st = vi.hoisted(() => ({ fail: "" as string, flow: { id: "11111111-1111-4111-8111-111111111111", name: "After the call", steps: [{ kind: "email", title: "Mail" }, { kind: "call", title: "Call" }] } as unknown, eqs: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "a", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const data: Record<string, unknown[]> = {
  engage_enrolments: [{ id: "e1", prospect_id: "d1", contact_id: "c1" }, { id: "e2", prospect_id: "d2", contact_id: "c2" }],
  engage_activities: [
    { id: 1, enrolment_id: "e1", step_index: 0, action: "complete_step", outcome: null },
    { id: 2, enrolment_id: "e2", step_index: 0, action: "skip_step", outcome: null },
    { id: 3, enrolment_id: "e1", step_index: 1, action: "complete_step", outcome: "follow_up" },
  ],
  contacts_current: [{ id: "c1", name: "Dana Smith" }, { id: "c2", name: "Ravi Patel" }],
  remote_prospects_current: [{ id: "d1", name: "Acme" }, { id: "d2", name: "Beta" }],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "gte", "in"]) q[m] = () => q;
      q.eq = (col: string, v: unknown) => {
        st.eqs.push([t, col, v]);
        return q;
      };
      const res = (rows: unknown) => (st.fail === t ? { data: null, error: { message: "boom" } } : { data: rows, error: null });
      q.maybeSingle = async () => res(st.flow);
      q.range = async (from: number) => res(from > 0 ? [] : data[t]);
      q.then = (r: (v: unknown) => unknown) => r(res(data[t]));
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const F = "11111111-1111-4111-8111-111111111111";
const get = (qs: string) => GET(new NextRequest(`http://x/api?${qs}`));
beforeEach(() => {
  st.fail = "";
  st.eqs = [];
  st.flow = { id: F, name: "After the call", steps: [{ kind: "email", title: "Mail" }, { kind: "call", title: "Call" }] };
});

describe("engage step stats", () => {
  it("counts each step, with the people behind each count and their deal", async () => {
    const r = await get(`flowId=${F}&days=90`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.days).toBe(90);
    expect(j.steps[0]).toMatchObject({ index: 0, kind: "email", done: 1, skipped: 1 });
    expect(j.steps[0].people.skipped).toEqual({ people: [{ enrolmentId: "e2", contactName: "Ravi Patel", prospectId: "d2", dealName: "Beta" }], more: false });
    expect(j.steps[1]).toMatchObject({ calls: 1, connectRate: 1 });
    expect(j.steps[1].people.connected.people.map((p: { contactName: string }) => p.contactName)).toEqual(["Dana Smith"]);
    // The flow's activity is read joined to its enrolment; the flow's enrolments are never all read (review 2026-12-20).
    expect(st.eqs).toContainEqual(["engage_activities", "engage_enrolments.flow_id", F]);
    expect(st.eqs.some(([t]) => t === "engage_enrolments")).toBe(false);
  });
  it("needs a flow id; a flow the caller can't see is 404", async () => {
    expect((await get("flowId=nope")).status).toBe(400);
    st.flow = null;
    expect((await get(`flowId=${F}`)).status).toBe(404);
  });
  it("a failed read is a 500 — never zeros", async () => {
    for (const t of ["engage_activities", "contacts_current", "engage_enrolments"]) {
      st.fail = t;
      expect((await get(`flowId=${F}`)).status).toBe(500);
    }
  });
});
