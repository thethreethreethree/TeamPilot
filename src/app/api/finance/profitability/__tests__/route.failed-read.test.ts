import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A failed read on the profitability and segments pages is a failed page, never an empty list (review 2026-12-14):
 * "no projects", "no idle resources" and "no unallocated overhead" are claims about the books, and a read error must
 * not make them. The overhead allocation keeps its own fallback (every loaded margin null), so it still answers 200.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET as profitability } from "@/app/api/finance/profitability/route";
import { GET as segments } from "@/app/api/finance/segments/route";
import { createClient } from "@/lib/supabase/server";

/** Every chain ends in a thenable carrying the table's result; `fail` names the tables whose read errors. */
function fakeSb(fail: string[]) {
  const result = (table: string) => (fail.includes(table) ? { data: null, error: { message: `${table} down` } } : { data: [], error: null });
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "range", "limit"]) c[m] = () => chain(table);
    c.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result(table)).then(ok, bad);
    return c;
  };
  return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: (t: string) => chain(t) };
}

beforeEach(() => vi.clearAllMocks());

describe("finance profitability — a failed read is not an empty list", () => {
  it("answers 200 when every read succeeds", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb([]) as never);
    expect((await profitability()).status).toBe(200);
  });
  it.each(["fin_project_profitability", "fin_cost_center_profitability", "fin_customer_profitability", "fin_overhead_unallocated"])(
    "a failed %s read is a 500 with a generic message",
    async (table) => {
      vi.mocked(createClient).mockResolvedValue(fakeSb([table]) as never);
      const res = await profitability();
      expect(res.status).toBe(500);
      expect((await res.json()).error).not.toContain("down");
    },
  );
  it("a failed overhead allocation read keeps its honest fallback (200)", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb(["fin_overhead_allocation"]) as never);
    expect((await profitability()).status).toBe(200);
  });
});

describe("finance segments — a failed read is not an empty list", () => {
  it("answers 200 when every read succeeds", async () => {
    vi.mocked(createClient).mockResolvedValue(fakeSb([]) as never);
    expect((await segments()).status).toBe(200);
  });
  it.each(["fin_net_profit_by_customer", "fin_net_profit_by_cost_center", "fin_idle_resources", "fin_fully_depreciated_assets"])(
    "a failed %s read alone is a 500",
    async (table) => {
      vi.mocked(createClient).mockResolvedValue(fakeSb([table]) as never);
      expect((await segments()).status).toBe(500);
    },
  );
});
