import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * GET /api/finance/statements/cash-flow?from=&to= covers the page's period through fin_cash_flow_between (0590) and says
 * what it covered; with no range, or before 0590 is applied, it adds up every period and answers range null, so the
 * page calls it "All time" (supervisor 2026-12-24).
 */
const st = vi.hoisted(() => ({
  rpcArgs: null as null | Record<string, unknown>,
  rpc: { data: [] as unknown[] | null, error: null as null | { code?: string; message?: string } },
  summary: [] as Array<{ section: string; net_amount: string }>,
  summaryReads: 0,
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (_fn: string, args: Record<string, unknown>) => {
      st.rpcArgs = args;
      return st.rpc;
    },
  }),
}));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedResult: async () => {
    st.summaryReads += 1;
    return { data: st.summary, error: null };
  },
}));

import { GET } from "../route";

const req = (qs = "") => new NextRequest(`http://localhost/api/finance/statements/cash-flow${qs}`);

beforeEach(() => {
  st.rpcArgs = null;
  st.rpc = { data: [], error: null };
  st.summary = [{ section: "operating", net_amount: "999" }];
  st.summaryReads = 0;
});

describe("GET /api/finance/statements/cash-flow — the period", () => {
  it("a range is summed by the function for those days and answered with that range", async () => {
    st.rpc = { data: [{ section: "operating", net_amount: "120.5" }, { section: "financing", net_amount: "-20" }], error: null };
    const j = await (await GET(req("?from=2031-03-01&to=2031-03-31"))).json();
    expect(st.rpcArgs).toEqual({ p_from: "2031-03-01", p_to: "2031-03-31" });
    expect(st.summaryReads).toBe(0);
    expect(j.range).toEqual({ from: "2031-03-01", to: "2031-03-31" });
    expect(j.netChange).toBe(100.5);
    expect(j.sections[0].netAmount).toBe(120.5);
  });

  it("an open end is passed as null", async () => {
    await GET(req("?to=2031-03-31"));
    expect(st.rpcArgs).toEqual({ p_from: null, p_to: "2031-03-31" });
  });

  it("no range reads every period and answers range null", async () => {
    const j = await (await GET(req())).json();
    expect(st.rpcArgs).toBeNull();
    expect(j.range).toBeNull();
    expect(j.netChange).toBe(999);
  });

  it("before 0590 is applied, a range is answered as all time and says so", async () => {
    st.rpc = { data: null, error: { code: "PGRST202", message: "Could not find the function public.fin_cash_flow_between(p_from, p_to) in the schema cache" } };
    const j = await (await GET(req("?from=2031-03-01&to=2031-03-31"))).json();
    expect(j.range).toBeNull();
    expect(j.netChange).toBe(999);
  });

  it("any other failure of the function is a 500, never all time passed off as the month", async () => {
    st.rpc = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    const res = await GET(req("?from=2031-03-01&to=2031-03-31"));
    expect(res.status).toBe(500);
    expect(st.summaryReads).toBe(0);
  });

  it("a day that does not exist is refused", async () => {
    expect((await GET(req("?from=2031-02-30"))).status).toBe(400);
    expect((await GET(req("?to=yesterday"))).status).toBe(400);
  });
});
