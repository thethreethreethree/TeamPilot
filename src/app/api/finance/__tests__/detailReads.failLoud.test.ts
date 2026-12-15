import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** Review 2026-12-14: an invoice / bill drill-down or a budget read that failed answered "no lines" / "not posted". */
const st = vi.hoisted(() => ({ fail: null as string | null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => {
      const res = st.fail === table ? { data: null, error: { message: "boom" } } : { data: table === "fin_source_postings" ? { entry_id: "e1" } : table === "fin_settings" ? { variance_alert_pct: "25.00" } : [{ line_no: 1 }], error: null };
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.maybeSingle = async () => res;
      q.then = (r: (v: unknown) => unknown) => r(res);
      return q;
    },
  })),
}));

import { GET as invoice } from "../ar/invoices/[id]/route";
import { GET as bill } from "../ap/bills/[id]/route";
import { GET as budgets } from "../budgets/route";

const req = () => new NextRequest("http://x/api");
const p = { params: Promise.resolve({ id: "9ce88802-f075-41e5-8e04-57ef51ece021" }) };
beforeEach(() => (st.fail = null));

describe("finance detail reads fail loud", () => {
  it("invoice: lines and ledger on success", async () => {
    const r = await invoice(req(), p);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ lines: [{ line_no: 1 }], gl: [{ line_no: 1 }] });
  });
  for (const t of ["fin_invoice_lines", "fin_source_postings", "fin_journal_lines"]) {
    it(`invoice: a failed ${t} read is a 500`, async () => {
      st.fail = t;
      expect((await invoice(req(), { params: Promise.resolve({ id: "9ce88802-f075-41e5-8e04-57ef51ece021" }) })).status).toBe(500);
    });
  }
  it("bill: a failed lines read is a 500; success is 200", async () => {
    expect((await bill(req(), { params: Promise.resolve({ id: "edbab455-72c7-4a5d-8440-b40bcc0500c0" }) })).status).toBe(200);
    st.fail = "fin_bill_lines";
    expect((await bill(req(), { params: Promise.resolve({ id: "edbab455-72c7-4a5d-8440-b40bcc0500c0" }) })).status).toBe(500);
  });
  it("budgets: a failed list read is a 500; success is 200", async () => {
    expect((await budgets()).status).toBe(200);
    st.fail = "fin_budgets";
    expect((await budgets()).status).toBe(500);
  });
  it("budgets: carries the stored variance threshold; a failed threshold read is a 500, not a default (review 2026-12-15)", async () => {
    expect(await (await budgets()).json()).toMatchObject({ varianceAlertPct: 25 });
    st.fail = "fin_settings";
    expect((await budgets()).status).toBe(500);
  });
});
