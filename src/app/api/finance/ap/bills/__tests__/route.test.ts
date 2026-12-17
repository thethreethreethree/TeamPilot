import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({
  billInsert: { data: { id: "b1" } as unknown, error: null as unknown },
  lineErr: null as unknown,
  deleted: [] as string[],
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => {
      if (t === "fin_bills") {
        return {
          insert: () => ({ select: () => ({ single: async () => st.billInsert }) }),
          delete: () => {
            const c = { eq: (_k: string, v: string) => { if (_k === "id") st.deleted.push(v); return c; }, select: async () => ({ data: [{ id: "b1" }], error: null }) };
            return c;
          },
        };
      }
      if (t === "fin_bill_lines") return { insert: async () => ({ error: st.lineErr }) };
      throw new Error(t);
    },
  }),
}));

import { POST } from "../route";

const V = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const body = { vendorId: V, billNumber: "B-1", billDate: "2026-12-17", lines: [{ accountId: A, amount: 10 }] };
const req = (b: unknown) => new NextRequest("http://x/api/finance/ap/bills", { method: "POST", body: JSON.stringify(b) });

beforeEach(() => {
  st.billInsert = { data: { id: "b1" }, error: null };
  st.lineErr = null;
  st.deleted = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/finance/ap/bills", () => {
  it("creates the draft with its lines", async () => {
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("b1");
    expect(st.deleted).toEqual([]);
  });

  it("lines refused: the empty draft is removed so the number is free, and the reason is plain", async () => {
    st.lineErr = { code: "23503", message: "violates foreign key" };
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    const j = await res.json();
    expect(j.error).toMatch(/was not created/);
    expect(j.id).toBeUndefined();
    expect(st.deleted).toEqual(["b1"]);
  });

  it("a header refusal creates nothing and touches no lines", async () => {
    st.billInsert = { data: null, error: { message: "duplicate" } };
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect(st.deleted).toEqual([]);
  });

  it("a non-positive amount or no lines is refused before any write", async () => {
    expect((await POST(req({ ...body, lines: [{ accountId: A, amount: 0 }] }))).status).toBe(400);
    expect((await POST(req({ ...body, lines: [] }))).status).toBe(400);
  });
});
