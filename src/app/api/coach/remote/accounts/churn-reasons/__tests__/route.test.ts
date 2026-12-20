import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/accounts/churn-reasons (C-CS-11): read as the caller; failed reads are 500s. */
const st = vi.hoisted(() => ({ deals: [] as unknown[] | null, result: null as unknown, throws: false, asked: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
const CALLER = { caller: true };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => CALLER }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async (db: unknown, _r: unknown, o: unknown) => (st.asked.push([db, o]), st.deals)) }));
vi.mock("@/lib/coach/remote/revenue/churnReasons", () => ({
  churnReasonsFor: vi.fn(async (db: unknown, _a: unknown, viewer: string, deals: unknown) => {
    if (st.throws) throw new Error("boom");
    st.asked.push([db, viewer, deals]);
    return st.result;
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = () => GET(new NextRequest("http://x/api"));
beforeEach(() => {
  st.deals = [{ id: "d1" }];
  st.result = { churned: 1, withBrief: 0, noBrief: 1, kinds: [], showShares: false };
  st.throws = false;
  st.asked = [];
});

describe("churn reasons route", () => {
  it("reads the deals and briefs as the caller, for the caller", async () => {
    const r = await get();
    expect(await r.json()).toEqual(st.result);
    expect(st.asked).toEqual([[CALLER, { companyId: "co1", lite: true }], [CALLER, "u1", [{ id: "d1" }]]]);
  });
  it("failed reads are 500s", async () => {
    st.deals = null;
    expect((await get()).status).toBe(500);
    st.deals = [];
    st.throws = true;
    expect((await get()).status).toBe(500);
  });
});
