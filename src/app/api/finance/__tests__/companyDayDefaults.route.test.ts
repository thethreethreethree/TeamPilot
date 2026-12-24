import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * One-click finance actions take the company day when no date is sent (2026-12-24). The finance pages used to send
 * the browser day, which is not the ledger day for a user away from the company zone; they now send none and the
 * route asks the database (fin_company_today, AMD-010). A date that is sent is still used as given.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const st = vi.hoisted(() => ({ company: "co1" as string | null, inserted: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => st.company) }));
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc,
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        st.inserted.push(row);
        return { select: () => ({ maybeSingle: async () => ({ data: { id: "asset-1" }, error: null }) }) };
      },
    }),
  })),
}));

import { POST as pay } from "@/app/api/finance/ap/bills/[id]/pay/route";
import { POST as receipt } from "@/app/api/finance/ar/invoices/[id]/receipt/route";
import { POST as po } from "@/app/api/finance/ap/pos/[id]/route";
import { POST as assets } from "@/app/api/finance/assets/route";

const ID = "44444444-4444-4444-8444-444444444444";
const ACCT = "55555555-5555-4555-8555-555555555555";
const req = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = { params: Promise.resolve({ id: ID }) };
const asset = { action: "register", name: "Van", assetAccountId: ACCT, cost: 1000, usefulLifeMonths: 36 };

beforeEach(() => {
  vi.clearAllMocks();
  st.company = "co1";
  st.inserted = [];
  rpc.mockImplementation(async (fn: string) => (fn === "fin_company_today" ? { data: "2026-06-16", error: null } : { data: "id-1", error: null }));
});

const posted = (fn: string) => rpc.mock.calls.find((c) => c[0] === fn)?.[1];

describe("with no date the company day is used", () => {
  it("pay a bill", async () => {
    expect((await pay(req({ amount: 10 }), ctx)).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fin_company_today", { p_company: "co1" });
    expect(posted("fin_pay_bill")).toMatchObject({ p_payment_date: "2026-06-16" });
  });

  it("record a receipt", async () => {
    expect((await receipt(req({ amount: 10 }), ctx)).status).toBe(200);
    expect(posted("fin_record_receipt")).toMatchObject({ p_receipt_date: "2026-06-16" });
  });

  it("convert a purchase order", async () => {
    expect((await po(req({ action: "convert", billNumber: "BILL-7" }), ctx)).status).toBe(200);
    expect(posted("fin_convert_po_to_bill")).toEqual({ p_po_id: ID, p_bill_number: "BILL-7", p_bill_date: "2026-06-16" });
  });

  it("register an asset", async () => {
    expect((await assets(req(asset))).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fin_company_today", { p_company: "co1" });
    expect(st.inserted[0]).toMatchObject({ company_id: "co1", acquired_date: "2026-06-16" });
  });
});

describe("a date that is sent is used as given, with no company day read", () => {
  it.each([
    ["pay", () => pay(req({ amount: 10, paymentDate: "2026-06-01" }), ctx), "fin_pay_bill", "p_payment_date"],
    ["receipt", () => receipt(req({ amount: 10, receiptDate: "2026-06-01" }), ctx), "fin_record_receipt", "p_receipt_date"],
    ["convert", () => po(req({ action: "convert", billNumber: "B", billDate: "2026-06-01" }), ctx), "fin_convert_po_to_bill", "p_bill_date"],
  ] as const)("%s", async (_n, call, fn, key) => {
    expect((await call()).status).toBe(200);
    expect(posted(fn)).toMatchObject({ [key]: "2026-06-01" });
    expect(rpc).not.toHaveBeenCalledWith("fin_company_today", expect.anything());
  });

  it("asset", async () => {
    await assets(req({ ...asset, acquiredDate: "2026-06-01" }));
    expect(st.inserted[0]).toMatchObject({ acquired_date: "2026-06-01" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("with no date and no company nothing is posted", () => {
  it.each([
    ["pay", () => pay(req({ amount: 10 }), ctx)],
    ["receipt", () => receipt(req({ amount: 10 }), ctx)],
    ["convert", () => po(req({ action: "convert", billNumber: "B" }), ctx)],
  ] as const)("%s", async (_n, call) => {
    st.company = null;
    expect((await call()).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a convert with no bill number is still refused", async () => {
    expect((await po(req({ action: "convert" }), ctx)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
