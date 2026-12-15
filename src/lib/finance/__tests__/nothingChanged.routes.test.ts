import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Finance writes that row-level security refuses (2026-12-15). RLS refuses an UPDATE or DELETE by touching no row and
 * raising no error, so these routes answered { ok: true } to a person without permission. Now: no row → 403.
 */
const st = vi.hoisted(() => ({ rows: [] as Array<{ id: string }>, ops: [] as string[] }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      q.update = () => { st.ops.push(`update:${t}`); return q; };
      q.delete = () => { st.ops.push(`delete:${t}`); return q; };
      q.eq = () => q;
      q.select = async () => ({ data: st.rows, error: null });
      return q;
    },
  }),
}));
import { POST as contractors } from "@/app/api/finance/contractors/route";
import { POST as reports } from "@/app/api/finance/reports/route";
import { DELETE as dunning } from "@/app/api/finance/ar/dunning/route";

const ID = "11111111-1111-4111-8111-111111111111";
const post = (body: unknown) => new NextRequest("http://x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  st.rows = [];
  st.ops = [];
});

describe("finance writes refused by row-level security", () => {
  it("marking a vendor 1099 without permission is a 403, not ok", async () => {
    const res = await contractors(post({ vendorId: ID, is1099: true }));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(/Nothing was changed/);
    expect(st.ops).toEqual(["update:fin_vendors"]);
  });
  it("marking it with permission is ok", async () => {
    st.rows = [{ id: ID }];
    expect((await contractors(post({ vendorId: ID, is1099: true }))).status).toBe(200);
  });
  it("deleting a report someone may not delete is a 403; one they may is ok", async () => {
    expect((await reports(post({ action: "delete", id: ID }))).status).toBe(403);
    st.rows = [{ id: ID }];
    expect((await reports(post({ action: "delete", id: ID }))).status).toBe(200);
  });
  it("deleting a reminder policy someone may not delete is a 403; a malformed id is a 404", async () => {
    expect((await dunning(new NextRequest(`http://x/api/finance/ar/dunning?id=${ID}`, { method: "DELETE" }))).status).toBe(403);
    expect((await dunning(new NextRequest("http://x/api/finance/ar/dunning?id=abc", { method: "DELETE" }))).status).toBe(404);
    st.rows = [{ id: ID }];
    expect((await dunning(new NextRequest(`http://x/api/finance/ar/dunning?id=${ID}`, { method: "DELETE" }))).status).toBe(200);
  });
});
