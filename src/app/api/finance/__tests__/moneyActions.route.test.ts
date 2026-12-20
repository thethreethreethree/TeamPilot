import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The five finance actions that post to the ledger (review 2026-12-17): approve and pay a bill, issue an invoice,
 * record a receipt, issue a credit note. The finance functions hold the role rules; the route must refuse a bad
 * id and a signed-out caller before calling one, pass only the checked fields, and turn a refusal into a plain 403.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
let user: { id: string } | null = { id: "u1" };
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user } }) }, rpc })) }));

import { POST as approve } from "@/app/api/finance/ap/bills/[id]/approve/route";
import { POST as pay } from "@/app/api/finance/ap/bills/[id]/pay/route";
import { POST as issueInvoice } from "@/app/api/finance/ar/invoices/[id]/issue/route";
import { POST as receipt } from "@/app/api/finance/ar/invoices/[id]/receipt/route";
import { POST as issueCredit } from "@/app/api/finance/ar/credit-notes/[id]/issue/route";

const ID = "44444444-4444-4444-8444-444444444444";
const req = (body: unknown = {}) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const payBody = { amount: 120.5, paymentDate: "2026-12-10" };
const rcptBody = { amount: 99, receiptDate: "2026-12-10" };

const cases: Array<[string, (id?: string) => Promise<Response>]> = [
  ["approve bill", (id) => approve(req(), ctx(id))],
  ["pay bill", (id) => pay(req(payBody), ctx(id))],
  ["issue invoice", (id) => issueInvoice(req(), ctx(id))],
  ["record receipt", (id) => receipt(req(rcptBody), ctx(id))],
  ["issue credit note", (id) => issueCredit(req(), ctx(id))],
];

beforeEach(() => {
  vi.clearAllMocks();
  user = { id: "u1" };
  rpc.mockResolvedValue({ data: "entry-1", error: null });
});

describe.each(cases)("%s", (_n, call) => {
  it("404 for an id that is not a uuid, with no ledger call", async () => {
    expect((await call("nope")).status).toBe(404);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("401 when signed out, with no ledger call", async () => {
    user = null;
    expect((await call()).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns the posted entry id", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).entryId).toBe("entry-1");
  });

  it("a role refusal from the finance function is a 403 in its own words", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Only finance roles can do that." } });
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Only finance roles can do that.");
  });

  it("an unexpected database error is a 500 that does not leak its text", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "internal detail" } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/internal detail/);
    spy.mockRestore();
  });
});

describe("pay and receipt amounts", () => {
  it("pass the checked fields and default the cash account to 1000", async () => {
    await pay(req(payBody), ctx());
    expect(rpc).toHaveBeenCalledWith("fin_pay_bill", { p_bill_id: ID, p_amount: 120.5, p_payment_date: "2026-12-10", p_cash_code: "1000" });
    await receipt(req({ ...rcptBody, cashCode: "1010" }), ctx());
    expect(rpc).toHaveBeenCalledWith("fin_record_receipt", { p_invoice_id: ID, p_amount: 99, p_receipt_date: "2026-12-10", p_cash_code: "1010" });
  });

  it("refuse a zero or negative amount, a bad date and an extra field before the ledger", async () => {
    for (const b of [{ ...payBody, amount: 0 }, { ...payBody, amount: -5 }, { ...payBody, paymentDate: "12/10/2026" }, { ...payBody, billId: "other" }]) {
      expect((await pay(req(b), ctx())).status).toBe(400);
    }
    for (const b of [{ ...rcptBody, amount: 0 }, { ...rcptBody, receiptDate: "2026-02-30" }, { ...rcptBody, companyId: "x" }]) {
      expect((await receipt(req(b), ctx())).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuse an amount the ledger would round (a fifth decimal), before the ledger (2026-12-21)", async () => {
    // 99.99995 was stored as 100.0000 after the overpayment check passed it as 99.99995: the bill was left unpaid
    // with nothing outstanding.
    expect((await pay(req({ ...payBody, amount: 99.99995 }), ctx())).status).toBe(400);
    expect((await receipt(req({ ...rcptBody, amount: 10.00001 }), ctx())).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
