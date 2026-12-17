import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/finance/rates: unread mileage or per diem is a 500; unread exchange rates are said (fxFailed), never "none set". */
const st = vi.hoisted(() => ({ fail: new Set<string>() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => {
      const res = st.fail.has(t) ? { data: null, error: { message: "x" } } : { data: [{ id: `${t}-1` }], error: null };
      const p = Promise.resolve(res);
      return { select: () => ({ order: () => Object.assign(p, { limit: async () => res }) }) };
    },
  })),
}));
import { GET } from "../route";

beforeEach(() => {
  st.fail = new Set();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("finance rates", () => {
  it("returns all three lists", async () => {
    const j = await (await GET()).json();
    expect([j.mileage.length, j.perDiem.length, j.fx.length, j.fxFailed]).toEqual([1, 1, 1, false]);
  });
  it("unread exchange rates are said, not shown as none set", async () => {
    st.fail.add("fin_exchange_rates");
    const r = await GET();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.fxFailed).toBe(true);
    expect(j.mileage).toHaveLength(1);
  });
  it("unread mileage or per diem is a 500", async () => {
    st.fail.add("fin_mileage_rates");
    expect((await GET()).status).toBe(500);
    st.fail = new Set(["fin_per_diem_rates"]);
    expect((await GET()).status).toBe(500);
  });
});
