import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/finance/inventory chooses the open period for the company's day and returns that day, so the page can name
 * it when no period holds it (2026-12-24). A failed company read falls back to the UTC day instead of refusing.
 */
const st = vi.hoisted(() => ({ company: "co1" as string | null, throws: false, periodDay: [] as unknown[] }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentCompanyId: async () => {
    if (st.throws) throw new Error("profiles read failed");
    return st.company;
  },
}));
const rpc = vi.fn();
function chain(table: string) {
  const c: Record<string, unknown> = {};
  const done = Promise.resolve({ data: table === "fin_periods" ? [{ id: "p1", status: "open" }] : [], error: null });
  for (const k of ["select", "order", "eq", "gte"]) c[k] = () => c;
  c.lte = (_col: string, v: unknown) => {
    st.periodDay.push(v);
    return c;
  };
  c.limit = () => done;
  c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => done.then(res, rej);
  return c;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => chain(t),
    rpc,
  }),
}));

import { GET } from "../route";

beforeEach(() => {
  st.company = "co1";
  st.throws = false;
  st.periodDay = [];
  rpc.mockReset();
  rpc.mockResolvedValue({ data: "2031-01-01", error: null });
});

describe("GET /api/finance/inventory — the period day", () => {
  it("chooses the period for the company day and returns that day", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.today).toBe("2031-01-01");
    expect(j.openPeriodId).toBe("p1");
    expect(st.periodDay).toEqual(["2031-01-01"]);
  });

  it("a failed company read chooses the period for the UTC day, still answers, and names no day", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.throws = true;
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).today).toBeNull();
    expect(st.periodDay).toEqual([new Date().toISOString().slice(0, 10)]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a failed or empty company day read names no day either", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const answer of [{ data: null, error: { message: "timeout" } }, { data: "not a day", error: null }]) {
      rpc.mockResolvedValueOnce(answer);
      st.periodDay = [];
      const j = await (await GET()).json();
      expect(j.today).toBeNull();
      expect(st.periodDay).toEqual([new Date().toISOString().slice(0, 10)]);
    }
  });
});
