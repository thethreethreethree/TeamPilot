import { describe, it, expect, vi, beforeEach } from "vitest";

const st = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null, company: "co1" as string | null, rpc: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => st.company }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: st.user } }) }, rpc: st.rpc }),
}));

import { GET } from "../route";

beforeEach(() => {
  st.user = { id: "u1" };
  st.company = "co1";
  st.rpc.mockReset();
  st.rpc.mockResolvedValue({ data: "2026-06-16", error: null });
});

describe("GET /api/finance/today", () => {
  it("answers the company day from the database", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ today: "2026-06-16" });
    expect(st.rpc).toHaveBeenCalledWith("fin_company_today", { p_company: "co1" });
  });
  it("a failed or empty database read answers 503, not the UTC day, so the page keeps the browser day", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.rpc.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
    const failed = await GET();
    expect(failed.status).toBe(503);
    expect(await failed.json()).not.toHaveProperty("today");
    st.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await GET()).status).toBe(503);
  });
  it("401 signed out, 400 with no company, and no database read either way", async () => {
    st.user = null;
    expect((await GET()).status).toBe(401);
    st.user = { id: "u1" };
    st.company = null;
    expect((await GET()).status).toBe(400);
    expect(st.rpc).not.toHaveBeenCalled();
  });
});
