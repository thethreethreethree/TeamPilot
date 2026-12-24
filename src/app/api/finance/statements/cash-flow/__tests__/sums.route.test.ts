import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * GET /api/finance/statements/cash-flow adds every period's rows in whole ten-thousandths (the ledger is
 * numeric(19,4)), so a statement that balances returns exactly zero, never a float leftover the page would print as
 * "$-0.00"; and whether money is unclassified is decided on that exact total (2026-12-24).
 */
const st = vi.hoisted(() => ({ rows: [] as Array<{ section: string; net_amount: string | number | null }>, fail: false }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
}));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedResult: async () => (st.fail ? { data: null, error: new Error("read failed") } : { data: st.rows, error: null }),
}));

import { GET } from "../route";

const req = () => new NextRequest("http://localhost/api/finance/statements/cash-flow");

beforeEach(() => {
  st.rows = [];
  st.fail = false;
});

describe("GET /api/finance/statements/cash-flow — exact sums", () => {
  it("rows that cancel across periods sum to exactly zero", async () => {
    st.rows = [
      { section: "operating", net_amount: "0.1" },
      { section: "operating", net_amount: "0.2" },
      { section: "operating", net_amount: "-0.3" },
      { section: "operating", net_amount: "0.0001" },
      { section: "operating", net_amount: "0.0002" },
      { section: "operating", net_amount: "-0.0003" },
      { section: "financing", net_amount: "1000.0001" },
      { section: "financing", net_amount: "-1000.0001" },
    ];
    const j = await (await GET(req())).json();
    const op = j.sections.find((s: { section: string }) => s.section === "operating");
    expect(op.netAmount).toBe(0);
    expect(j.netChange).toBe(0);
    expect(j.hasUnclassified).toBe(false);
  });

  it("keeps four-decimal amounts exact and totals them", async () => {
    st.rows = [
      { section: "operating", net_amount: "1234.5678" },
      { section: "investing", net_amount: "-200.1234" },
      { section: "unclassified", net_amount: "10.01" },
    ];
    const j = await (await GET(req())).json();
    expect(j.sections.map((s: { netAmount: number }) => s.netAmount)).toEqual([1234.5678, -200.1234, 0, 10.01]);
    expect(j.netChange).toBe(1044.4544);
    expect(j.hasUnclassified).toBe(true);
    expect(j.unclassifiedAmount).toBe(10.01);
  });

  it("unclassified leftovers that cancel are not called incomplete; under half a cent is not either", async () => {
    st.rows = [
      { section: "unclassified", net_amount: "0.1" },
      { section: "unclassified", net_amount: "0.2" },
      { section: "unclassified", net_amount: "-0.3" },
    ];
    expect((await (await GET(req())).json()).hasUnclassified).toBe(false);
    st.rows = [{ section: "unclassified", net_amount: "0.0049" }];
    expect((await (await GET(req())).json()).hasUnclassified).toBe(false);
    // Half a cent prints as $0.01, so it is marked: the row and its mark agree.
    st.rows = [{ section: "unclassified", net_amount: "0.005" }];
    expect((await (await GET(req())).json()).hasUnclassified).toBe(true);
    st.rows = [{ section: "unclassified", net_amount: "-0.005" }];
    expect((await (await GET(req())).json()).hasUnclassified).toBe(true);
  });

  it("a failed read is a 500, never a zeroed statement", async () => {
    st.fail = true;
    const res = await GET(req());
    expect(res.status).toBe(500);
  });

  it("long decimals from a weighted split add up before rounding, not row by row", async () => {
    // A 100.00 receipt split three ways by weight, booked in three periods: each row is 33.333…, the section is 100.
    st.rows = [
      { section: "operating", net_amount: "33.333333333333" },
      { section: "operating", net_amount: "33.333333333333" },
      { section: "operating", net_amount: "33.333333333334" },
    ];
    const j = await (await GET(req())).json();
    expect(j.sections[0].netAmount).toBe(100);
    expect(j.netChange).toBe(100);
  });
});
