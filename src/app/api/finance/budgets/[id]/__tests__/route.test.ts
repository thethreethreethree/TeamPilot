import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** GET /api/finance/budgets/[id]: a budget with more than 1000 lines comes back whole; a failed read is a 500. */
const st = vi.hoisted(() => ({ rows: 1, fail: false }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) chain[m] = () => chain;
    chain.range = async (from: number, to: number) => {
      if (st.fail) return { data: null, error: { message: "down" } };
      const all = Array.from({ length: st.rows }, (_, i) => ({ budget_line_id: `l${i}` }));
      return { data: all.slice(from, to + 1), error: null };
    };
    return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => chain };
  }),
}));
import { GET } from "../route";

const get = () => GET(new NextRequest("http://x/api/finance/budgets/b1"), { params: Promise.resolve({ id: "b1" }) });
beforeEach(() => { st.rows = 1; st.fail = false; vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("budget lines", () => {
  it("a budget past 1000 lines comes back whole", async () => {
    st.rows = 1250;
    expect((await (await get()).json()).lines).toHaveLength(1250);
  });
  it("a failed read is a 500, not an empty budget", async () => {
    st.fail = true;
    expect((await get()).status).toBe(500);
  });
});
