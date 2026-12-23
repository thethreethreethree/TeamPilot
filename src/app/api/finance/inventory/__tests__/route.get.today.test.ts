import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/** The default period is the one holding the company's day, asked of fin_company_today, not the UTC day (2026-12-24). */
const st = vi.hoisted(() => ({
  company: "c1" as string | null,
  today: { data: "2027-01-01" as unknown, error: null as unknown },
  periodFilters: [] as Array<[string, string, unknown]>,
  rpc: [] as Array<[string, unknown]>,
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => st.company }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const rows = (table: string) => {
      const q: Record<string, unknown> = {};
      const done = { data: table === "fin_periods" ? [{ id: "jan", status: "open" }] : [], error: null };
      for (const m of ["select", "order", "eq", "limit", "lte", "gte"]) {
        q[m] = (col?: string, val?: unknown) => {
          if (table === "fin_periods" && (m === "lte" || m === "gte")) st.periodFilters.push([m, String(col), val]);
          return q;
        };
      }
      q.then = (resolve: (v: unknown) => unknown) => Promise.resolve(done).then(resolve);
      return q;
    };
    return {
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: (t: string) => rows(t),
      rpc: async (fn: string, args: unknown) => { st.rpc.push([fn, args]); return st.today; },
    };
  },
}));
vi.spyOn(console, "error").mockImplementation(() => {});

import { GET } from "../route";

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  // A fixed clock: the UTC day is 2026-06-15, apart from the company day the database answers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T23:30:00Z"));
  st.company = "c1";
  st.today = { data: "2027-01-01", error: null };
  st.periodFilters = [];
  st.rpc = [];
});

describe("GET /api/finance/inventory — the default period holds the company's day", () => {
  it("asks fin_company_today for the company and filters the period by that day", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(st.rpc).toEqual([["fin_company_today", { p_company: "c1" }]]);
    expect(st.periodFilters).toEqual([["lte", "start_date", "2027-01-01"], ["gte", "end_date", "2027-01-01"]]);
    expect((await res.json()).openPeriodId).toBe("jan");
  });

  it("a failed or odd read falls back to the UTC day, as before", async () => {
    const utc = "2026-06-15";
    for (const today of [{ data: null, error: { message: "boom" } }, { data: "not a day", error: null }]) {
      st.today = today;
      st.periodFilters = [];
      expect((await GET()).status).toBe(200);
      expect(st.periodFilters[0]?.[2]).toBe(utc);
    }
  });

  it("with no company it uses the UTC day and asks nothing", async () => {
    st.company = null;
    expect((await GET()).status).toBe(200);
    expect(st.rpc).toEqual([]);
    expect(st.periodFilters[0]?.[2]).toBe("2026-06-15");
  });
});
