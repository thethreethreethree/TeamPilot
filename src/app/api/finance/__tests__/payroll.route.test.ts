import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Recording a payroll run (review 2026-12-21): fin_payroll_identity_ck checks gross = net pay + withholdings exactly,
 * in the ten-thousandths numeric(19,4) keeps. The route checked it with a 0.005 allowance, so a run off by a fraction
 * of a cent passed here and failed at the insert as a database error.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
const insert = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ insert: (row: unknown) => (insert(row), { select: () => ({ maybeSingle: async () => ({ data: { id: "run1" }, error: null }) }) }) }),
  })),
}));

import { POST } from "@/app/api/finance/payroll/route";

const run = (o: Record<string, unknown>) =>
  POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "record", periodStart: "2026-12-01", periodEnd: "2026-12-15", payDate: "2026-12-16", ...o }) }) as never);

beforeEach(() => vi.clearAllMocks());

describe("POST payroll record", () => {
  it("refuses figures off by less than half a cent, before the insert", async () => {
    const res = await run({ gross: 1000.004, netPay: 1000, withholdings: 0 });
    expect(res.status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
  it("accepts figures that add up, float noise included", async () => {
    const res = await run({ gross: 0.3, netPay: 0.1, withholdings: 0.2 });
    expect(res.status).toBe(200);
    expect(insert).toHaveBeenCalledOnce();
  });
  it("refuses a fifth decimal", async () => {
    expect((await run({ gross: 100.00005, netPay: 100, withholdings: 0.00005 })).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
});
