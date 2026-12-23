import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/** A policy created with no date starts on the company's day, not UTC's (2026-12-24). */
const st = vi.hoisted(() => ({ inserted: [] as Array<Record<string, unknown>>, rpc: [] as Array<[string, unknown]> }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        st.inserted.push(row);
        return { select: () => ({ maybeSingle: async () => ({ data: { id: "p1" }, error: null }) }) };
      },
    }),
    rpc: async (fn: string, args: unknown) => { st.rpc.push([fn, args]); return { data: "2026-12-25", error: null }; },
  }),
}));

import { POST } from "../route";

const req = (b: unknown) => new NextRequest("http://x/api/finance/expense-policies", { method: "POST", body: JSON.stringify(b) });
// A fixed clock: the UTC day (2026-06-15) is never the company day the database answers (2026-12-25).
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-06-15T23:30:00Z")); st.inserted = []; st.rpc = []; });
afterEach(() => vi.useRealTimers());

describe("POST /api/finance/expense-policies — default start day", () => {
  it("no date given: the policy starts on fin_company_today", async () => {
    const res = await POST(req({ category: "travel", maxAmount: 100 }));
    expect(res.status).toBe(200);
    expect(st.rpc).toEqual([["fin_company_today", { p_company: "c1" }]]);
    expect(st.inserted[0]?.effective_from).toBe("2026-12-25");
  });

  it("a date given is kept and the company day is not asked", async () => {
    const res = await POST(req({ category: "travel", maxAmount: 100, effectiveFrom: "2027-02-01" }));
    expect(res.status).toBe(200);
    expect(st.rpc).toEqual([]);
    expect(st.inserted[0]?.effective_from).toBe("2027-02-01");
  });
});
