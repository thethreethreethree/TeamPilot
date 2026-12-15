import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** Audit 2026-12-15: a period that ends before it starts is refused with a message that says so, before the database. */
const st = vi.hoisted(() => ({ inserts: 0 }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      insert: () => {
        st.inserts += 1;
        return { select: () => ({ single: async () => ({ data: { id: "p1" }, error: null }) }) };
      },
    }),
  })),
}));

import { POST } from "../route";

const req = (startDate: string, endDate: string) =>
  new NextRequest("http://x/api/finance/periods", { method: "POST", body: JSON.stringify({ name: "Q1", startDate, endDate }), headers: { "content-type": "application/json" } });
beforeEach(() => { st.inserts = 0; });

describe("POST /api/finance/periods — date order", () => {
  it("a period that ends before it starts is refused with a plain reason and nothing is written", async () => {
    const r = await POST(req("2026-03-31", "2026-01-01"));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("A period can't end before it starts.");
    expect(st.inserts).toBe(0);
  });
  it("a one-day period is created", async () => {
    const r = await POST(req("2026-01-01", "2026-01-01"));
    expect(r.status).toBe(200);
    expect(st.inserts).toBe(1);
  });
});
