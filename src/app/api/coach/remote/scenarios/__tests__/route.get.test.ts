import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/scenarios (review 2026-12-20). Pinned: the list holds every scenario, past 200, read page by page;
 * ?id= returns just that one, however old, scoped to the manager's company; a malformed id is 400; a missing table says
 * training isn't ready; any other failed read is a 500.
 */
const ID = "11111111-1111-4111-8111-111111111111";
const st = vi.hoisted(() => ({
  mgr: { userId: "m-1", companyId: "co1" } as null | { userId: string; companyId: string },
  rows: [] as Array<{ id: string; company_id: string }>,
  eqs: [] as Array<[string, unknown]>,
  ranges: 0,
  err: null as null | { code: string; message: string },
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => st.mgr)));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let rows = st.rows;
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), (rows = rows.filter((r) => (r as Record<string, unknown>)[c] === v)), q);
      q.limit = async (n: number) => (st.err ? { data: null, error: st.err } : { data: rows.slice(0, n), error: null });
      q.range = async (from: number, to: number) => ((st.ranges += 1), st.err ? { data: null, error: st.err } : { data: rows.slice(from, to + 1), error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = (qs = "") => GET(new NextRequest(`http://x/api${qs}`));

beforeEach(() => {
  st.mgr = { userId: "m-1", companyId: "co1" };
  st.rows = Array.from({ length: 1250 }, (_, i) => ({ id: `s${i}`, company_id: "co1" }));
  st.eqs = [];
  st.ranges = 0;
  st.err = null;
});

describe("scenarios list", () => {
  it("holds every scenario past 200, read page by page", async () => {
    const j = await (await get()).json();
    expect(j.scenarios).toHaveLength(1250);
    expect(st.ranges).toBe(2);
  });
  it("?id= returns just that one, scoped to the manager's company", async () => {
    st.rows.push({ id: ID, company_id: "co1" }, { id: ID, company_id: "other" });
    const j = await (await get(`?id=${ID}`)).json();
    expect(j.scenarios).toEqual([{ id: ID, company_id: "co1" }]);
    expect(st.eqs).toEqual([["company_id", "co1"], ["id", ID]]);
  });
  it("a malformed id is 400; a rep is 403", async () => {
    expect((await get("?id=nope")).status).toBe(400);
    st.mgr = null;
    expect((await get()).status).toBe(403);
  });
  it("a missing table says training isn't ready; another failure is a 500", async () => {
    st.err = { code: "42P01", message: "missing" };
    expect(await (await get()).json()).toMatchObject({ available: false });
    st.err = { code: "XX000", message: "boom" };
    expect((await get()).status).toBe(500);
  });
});
