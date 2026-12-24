import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The 1099 worksheet opens on the year being filed (2026-12-24): last year while it is January for the company, this
 * year otherwise. January is read from the company day (fin_company_today, 0583), not the server clock, which is UTC.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const st = vi.hoisted(() => ({ company: "co1" as string | null, day: "2027-01-31", years: [] as unknown[] }));
const st2 = vi.hoisted(() => ({ throws: false }));
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentCompanyId: vi.fn(async () => {
    if (st2.throws) throw new Error("profiles read failed");
    return st.company;
  }),
}));
const rpc = vi.fn();
const chain = (rows: unknown[]) => {
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.eq = (col: string, v: unknown) => {
    if (col === "tax_year") st.years.push(v);
    return c;
  };
  c.order = () => Promise.resolve({ data: rows, error: null });
  return c;
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc,
    from: () => chain([]),
  })),
}));

import { GET } from "@/app/api/finance/contractors/route";

const get = (q = "") => GET(new Request(`http://x/api/finance/contractors${q}`) as never);

beforeEach(() => {
  vi.clearAllMocks();
  st.company = "co1";
  st2.throws = false;
  st.years = [];
  rpc.mockImplementation(async (fn: string) => (fn === "fin_company_today" ? { data: st.day, error: null } : { data: [], error: null }));
});

describe("the default tax year follows the company day", () => {
  it("January for the company opens last year", async () => {
    st.day = "2027-01-31";
    const j = await (await get()).json();
    expect(rpc).toHaveBeenCalledWith("fin_company_today", { p_company: "co1" });
    expect(j.year).toBe(2026);
    expect(st.years).toEqual([2026]);
  });

  it("February for the company opens this year, even while the UTC clock may still say January", async () => {
    st.day = "2027-02-01";
    expect((await (await get()).json()).year).toBe(2027);
  });

  it("December 31 for the company stays on that year", async () => {
    st.day = "2026-12-31";
    expect((await (await get()).json()).year).toBe(2026);
  });

  it("no company, or a failed company read, uses the UTC day and still answers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const utc = new Date();
    const expected = utc.getUTCMonth() === 0 ? utc.getUTCFullYear() - 1 : utc.getUTCFullYear();
    st.company = null;
    const a = await get();
    expect(a.status).toBe(200);
    expect((await a.json()).year).toBe(expected);
    st.company = "co1";
    st2.throws = true;
    const b = await get();
    expect(b.status).toBe(200);
    expect((await b.json()).year).toBe(expected);
    expect(rpc).not.toHaveBeenCalledWith("fin_company_today", expect.anything());
  });

  it("a year that is sent is used as given, with no company day read", async () => {
    expect((await (await get("?year=2024")).json()).year).toBe(2024);
    expect(rpc).not.toHaveBeenCalledWith("fin_company_today", expect.anything());
  });
});
