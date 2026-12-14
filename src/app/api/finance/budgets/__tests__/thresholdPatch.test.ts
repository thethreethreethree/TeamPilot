import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** Review 2026-12-15: the threshold write was scoped by "company_id is not null" and a zero-row update answered ok. */
const st = vi.hoisted(() => ({ rows: [{ company_id: "c1" }] as unknown[], eqs: [] as Array<[string, unknown]> }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => {
      const q: Record<string, unknown> = {};
      q.update = () => q;
      q.select = () => q;
      q.eq = (c: string, v: unknown) => { st.eqs.push([c, v]); return q; };
      q.then = (r: (v: unknown) => unknown) => r({ data: st.rows, error: null });
      return q;
    },
  })),
}));

import { PATCH } from "../route";

const req = (pct: unknown) => new NextRequest("http://x/api/finance/budgets", { method: "PATCH", body: JSON.stringify({ varianceAlertPct: pct }), headers: { "content-type": "application/json" } });
beforeEach(() => { st.rows = [{ company_id: "c1" }]; st.eqs = []; });

describe("PATCH /api/finance/budgets — variance threshold", () => {
  it("writes this company's row only", async () => {
    const r = await PATCH(req(15));
    expect(r.status).toBe(200);
    expect(st.eqs).toEqual([["company_id", "c1"]]);
  });
  it("a write that touched no row is a 404, not ok", async () => {
    st.rows = [];
    expect((await PATCH(req(15))).status).toBe(404);
  });
  it("an out-of-range value is refused", async () => {
    expect((await PATCH(req(150))).status).toBe(400);
  });
});
