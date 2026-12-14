import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Finance reads (review 2026-12-14): a failed read is a 500, never the "no data — initialize finance" empty state; only a
 * finance schema not yet applied degrades. Ledger lists are paged, so the 1001st bill can be found.
 */
const st = vi.hoisted(() => ({
  rpc: { data: null as unknown, error: null as null | { code?: string; message: string } },
  pages: [] as unknown[][],
  ranges: [] as number[],
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => st.rpc,
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "eq", "gt"]) q[m] = () => q;
      q.range = async (f: number) => (st.ranges.push(f), { data: st.pages[Math.floor(f / 1000)] ?? [], error: null });
      return q;
    },
  })),
}));
import { NextRequest } from "next/server";
import { GET as statements } from "../statements/route";
import { GET as arAging } from "../ar/aging/route";
import { GET as bills } from "../ap/bills/route";

beforeEach(() => {
  st.rpc = { data: null, error: null };
  st.pages = [];
  st.ranges = [];
});

describe("finance reads", () => {
  it("a failed statements read is a 500, not the empty state", async () => {
    st.rpc = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    expect((await statements(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("a finance schema not yet applied still degrades to empty", async () => {
    st.rpc = { data: null, error: { code: "42883", message: "function fin_statements does not exist" } };
    const r = await statements(new NextRequest("http://x/api"));
    expect(r.status).toBe(200);
    expect((await r.json()).statements).toBeNull();
  });
  it("a failed aging read is a 500", async () => {
    st.rpc = { data: null, error: { message: "connection reset" } };
    expect((await arAging()).status).toBe(500);
  });
  it("bills are read past 1000", async () => {
    st.pages = [Array.from({ length: 1000 }, (_, i) => ({ id: `b${i}` })), [{ id: "b1000" }]];
    const j = await (await bills()).json();
    expect(j.bills).toHaveLength(1001);
    expect(st.ranges).toEqual([0, 1000]);
  });
});
