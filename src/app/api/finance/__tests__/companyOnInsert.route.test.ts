import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Finance inserts name the caller's company (supervisor 2026-12-24). fin_exchange_rates, fin_opening_batches and
 * fin_opening_lines have no default for company_id and their insert rules check it, so a row without it was refused
 * for every finance role and the screen said the person lacked permission.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const st = vi.hoisted(() => ({ company: "co1" as string | null, inserts: [] as Array<[string, unknown]> }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => st.company) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (fn: string) => (fn === "fin_company_today" ? { data: "2026-06-16", error: null } : { data: null, error: null }),
    from: (t: string) => ({
      insert: (rows: unknown) => {
        st.inserts.push([t, rows]);
        const res = { data: { id: "b1" }, error: null };
        return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => res, maybeSingle: async () => res }) });
      },
    }),
  })),
}));

import { POST as rates } from "@/app/api/finance/rates/route";
import { POST as opening } from "@/app/api/finance/opening-balances/route";

const ACCT = "55555555-5555-4555-8555-555555555555";
const req = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  st.company = "co1";
  st.inserts = [];
});

describe("an exchange rate", () => {
  it("is inserted for the caller's company", async () => {
    const res = await rates(req({ kind: "fx", fromCurrency: "eur", toCurrency: "usd", rate: 1.1, asOfDate: "2026-12-01" }));
    expect(res.status).toBe(200);
    expect(st.inserts).toEqual([["fin_exchange_rates", { company_id: "co1", from_currency: "EUR", to_currency: "USD", rate: 1.1, as_of_date: "2026-12-01" }]]);
  });
});

describe("a rate sent with no date starts on the company day (2026-12-24)", () => {
  it("exchange rate", async () => {
    expect((await rates(req({ kind: "fx", fromCurrency: "EUR", toCurrency: "USD", rate: 1.1 }))).status).toBe(200);
    expect(st.inserts[0]?.[1]).toMatchObject({ company_id: "co1", as_of_date: "2026-06-16" });
  });
  it("mileage and per diem", async () => {
    await rates(req({ kind: "mileage", ratePerUnit: 0.3, unit: "km" }));
    await rates(req({ kind: "per_diem", dailyRate: 40, jurisdiction: "default" }));
    expect(st.inserts.map(([t, r]) => [t, (r as Record<string, unknown>).effective_from])).toEqual([
      ["fin_mileage_rates", "2026-06-16"],
      ["fin_per_diem_rates", "2026-06-16"],
    ]);
  });
  it("a sent date is kept", async () => {
    await rates(req({ kind: "mileage", effectiveFrom: "2026-01-01", ratePerUnit: 0.3, unit: "km" }));
    expect(st.inserts[0]?.[1]).toMatchObject({ effective_from: "2026-01-01" });
  });
});

describe("staging opening balances", () => {
  const body = { action: "stage", asOf: "2026-01-01", lines: [{ accountId: ACCT, debit: 10 }, { accountId: ACCT, credit: 10 }] };

  it("names the company on the batch and on every line", async () => {
    const res = await opening(req(body));
    expect(res.status).toBe(200);
    expect(st.inserts[0]).toEqual(["fin_opening_batches", { company_id: "co1", as_of: "2026-01-01", source: null }]);
    expect(st.inserts[1]?.[0]).toBe("fin_opening_lines");
    expect((st.inserts[1]?.[1] as Array<Record<string, unknown>>).map((l) => l.company_id)).toEqual(["co1", "co1"]);
  });

  it("with no company nothing is staged", async () => {
    st.company = null;
    expect((await opening(req(body))).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
