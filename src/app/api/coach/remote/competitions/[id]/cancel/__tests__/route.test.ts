import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/competitions/:id/cancel (0498): managers only; the manager who set it up or an admin; pinned
 * to the caller's company (another company's competition is not found); a second cancel is the same answer; the cancel
 * is its own row and is audited once.
 */
const ID = "00000000-0000-4000-8000-0000000000c1";
const st = vi.hoisted(() => ({
  manager: { userId: "m1", companyId: "co1" } as null | { userId: string; companyId: string },
  isAdmin: false,
  comp: { id: "x", created_by: "m1" } as null | { id: string; created_by: string },
  lookupErr: false,
  insertErr: null as null | { code: string; message: string },
  eqs: [] as Array<[string, unknown]>,
  inserts: [] as unknown[],
  audits: [] as unknown[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => st.manager)));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ isAdmin: st.isAdmin })) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_db: unknown, a: unknown) => void st.audits.push(a)) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      if (t === "remote_competition_cancels") return { insert: async (row: unknown) => (st.inserts.push(row), { error: st.insertErr }) };
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (st.eqs.push([c, v]), q),
        maybeSingle: async () => (st.lookupErr ? { data: null, error: { message: "x" } } : { data: st.comp, error: null }),
      };
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const cancel = (id = ID) => POST(new NextRequest(`http://x/api/coach/remote/competitions/${id}/cancel`, { method: "POST" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  Object.assign(st, { manager: { userId: "m1", companyId: "co1" }, isAdmin: false, comp: { id: ID, created_by: "m1" }, lookupErr: false, insertErr: null, eqs: [], inserts: [], audits: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cancel a competition", () => {
  it("the manager who set it up cancels it: one row, one audit, pinned to their company", async () => {
    const r = await cancel();
    expect(r.status).toBe(200);
    expect(st.eqs).toContainEqual(["company_id", "co1"]);
    expect(st.inserts).toEqual([{ competition_id: ID, company_id: "co1", cancelled_by: "m1" }]);
    expect(st.audits).toHaveLength(1);
  });
  it("a non-manager is refused before any read", async () => {
    st.manager = null;
    expect((await cancel()).status).toBe(403);
    expect(st.eqs).toEqual([]);
  });
  it("another manager is refused unless they are an admin", async () => {
    st.comp = { id: ID, created_by: "m2" };
    expect((await cancel()).status).toBe(403);
    expect(st.inserts).toEqual([]);
    st.isAdmin = true;
    expect((await cancel()).status).toBe(200);
  });
  it("a competition not in the caller's company, or a malformed id, is not found", async () => {
    st.comp = null;
    expect((await cancel()).status).toBe(404);
    expect((await cancel("nope")).status).toBe(404);
    expect(st.inserts).toEqual([]);
  });
  it("a second cancel is the same answer and isn't audited again", async () => {
    st.insertErr = { code: "23505", message: "dup" };
    const r = await cancel();
    expect(r.status).toBe(200);
    expect(st.audits).toEqual([]);
  });
  it("a failed lookup or write is a 500", async () => {
    st.lookupErr = true;
    expect((await cancel()).status).toBe(500);
    st.lookupErr = false;
    st.insertErr = { code: "XX000", message: "x" };
    expect((await cancel()).status).toBe(500);
  });
});
