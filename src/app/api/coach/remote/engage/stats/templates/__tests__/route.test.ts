import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/stats/templates (0553; Gong gap C-ENG-05). Pinned: per template, sends, people and replies
 * after it, through the caller's client; names from the latest version the caller can see; a failed read is a 500,
 * never zeros; before 0553 the answer says not available, not an empty table.
 */
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const st = vi.hoisted(() => ({ fail: "" as string, missing: false, nots: 0 }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "a", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const data: Record<string, unknown[]> = {
  engage_activities: [
    { id: 1, enrolment_id: "e1", step_index: 0, action: "complete_step", template_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    { id: 2, enrolment_id: "e1", step_index: 1, action: "complete_step", template_id: null },
    { id: 3, enrolment_id: "e1", step_index: 2, action: "replied", template_id: null },
    { id: 4, enrolment_id: "e2", step_index: 0, action: "complete_step", template_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
  ],
  engage_enrolments: [{ id: "e1", flow_id: "f1" }, { id: "e2", flow_id: "f1" }],
  engage_flows: [{ id: "f1", steps: [{ kind: "email", title: "Mail" }, { kind: "call", title: "Call" }, { kind: "email", title: "Again" }] }],
  email_templates: [
    { id: 9, template_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Recap v2", removed: false },
    { id: 5, template_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Recap", removed: false },
  ],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      let filteredNotNull = false;
      for (const m of ["select", "order", "gte", "in", "eq"]) q[m] = () => q;
      q.not = () => {
        filteredNotNull = true;
        st.nots += 1;
        return q;
      };
      q.limit = () => q;
      const res = (rows: unknown) => {
        if (st.missing && t === "engage_activities") return { data: null, error: { code: "42703", message: 'column engage_activities.template_id does not exist' } };
        return st.fail === t ? { data: null, error: { message: "boom" } } : { data: rows, error: null };
      };
      const rows = () => (t === "engage_activities" && filteredNotNull ? data[t]!.filter((r) => (r as { template_id: string | null }).template_id) : data[t]);
      q.range = async (from: number) => res(from > 0 ? [] : rows());
      q.then = (r: (v: unknown) => unknown) => r(res(rows()));
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";

const get = () => GET(new NextRequest("http://x/api/coach/remote/engage/stats/templates?days=30"));

beforeEach(() => {
  st.fail = "";
  st.missing = false;
  st.nots = 0;
});

describe("engage template stats", () => {
  it("counts sends, people and replies credited to the last email, named by the latest version", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    // e1's reply came after a done call step (step 1), so the template email stays the last email: credited to it.
    expect(j).toEqual({ available: true, days: 30, templates: [{ templateId: T, sent: 2, people: 2, replied: 1, name: "Recap v2", removed: false }] });
    expect(st.nots).toBe(1);
  });
  it("a failed read is a 500, never zeros", async () => {
    for (const t of ["engage_enrolments", "engage_flows", "email_templates"]) {
      st.fail = t;
      const r = await get();
      expect(r.status, t).toBe(500);
    }
  });
  it("before 0553 is applied it says not available", async () => {
    st.missing = true;
    const j = await (await get()).json();
    expect(j).toEqual({ available: false, days: 30, templates: [] });
  });
});
