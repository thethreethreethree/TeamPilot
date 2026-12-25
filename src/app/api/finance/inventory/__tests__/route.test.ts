import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const st = vi.hoisted(() => ({ inserted: [] as unknown[], rpc: [] as Array<[string, unknown]>, rpcErr: null as unknown, insertErr: null as null | { code: string; message: string }, company: "co1" as string | null }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => st.company }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ insert: (row: unknown) => { st.inserted.push(row); return { select: () => ({ single: async () => (st.insertErr ? { data: null, error: st.insertErr } : { data: { id: "i1" }, error: null }) }) }; } }),
    rpc: async (fn: string, args: unknown) => { st.rpc.push([fn, args]); return st.rpcErr ? { data: null, error: st.rpcErr } : { data: "e1", error: null }; },
  }),
}));

import { POST } from "../route";

const I = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";
const req = (b: unknown) => new NextRequest("http://x/api/finance/inventory", { method: "POST", body: JSON.stringify(b) });

beforeEach(() => { st.inserted = []; st.rpc = []; st.rpcErr = null; st.insertErr = null; st.company = "co1"; });

describe("POST /api/finance/inventory", () => {
  it("creates an item with the SKU and name trimmed", async () => {
    const res = await POST(req({ action: "create", sku: " A-1 ", name: " Widget " }));
    expect(res.status).toBe(200);
    // The item names the caller's company: the insert rule requires it (finance review 2026-12-24).
    expect(st.inserted).toEqual([{ company_id: "co1", sku: "A-1", name: "Widget" }]);
  });

  // Supervisor round 39, broken 2: the SKU is unique per company, so a second add after a lost answer is refused as taken.
  it("a SKU already taken is refused with a sentence that says so", async () => {
    st.insertErr = { code: "23505", message: "duplicate key value violates unique constraint \"fin_inv_sku_uq\"" };
    const res = await POST(req({ action: "create", sku: "A-1", name: "Widget" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "An item with this SKU already exists." });
  });

  it("with no company the item is refused before any write", async () => {
    st.company = null;
    const res = await POST(req({ action: "create", sku: "A-1", name: "Widget" }));
    expect(res.status).toBe(400);
    expect(st.inserted).toEqual([]);
  });

  it("a blank SKU, name or reason is refused before any write", async () => {
    expect((await POST(req({ action: "create", sku: "   ", name: "W" }))).status).toBe(400);
    expect((await POST(req({ action: "create", sku: "A", name: "  " }))).status).toBe(400);
    expect((await POST(req({ action: "adjust", itemId: I, qtyDelta: -1, reason: "    ", periodId: P }))).status).toBe(400);
    expect(st.inserted).toEqual([]);
    expect(st.rpc).toEqual([]);
  });

  it("each movement calls its own database function with its arguments", async () => {
    await POST(req({ action: "receive", itemId: I, qty: 5, unitCost: 2, periodId: P }));
    await POST(req({ action: "sell", itemId: I, qty: 1, periodId: P }));
    await POST(req({ action: "adjust", itemId: I, qtyDelta: -1, reason: "damaged", periodId: P }));
    expect(st.rpc.map((c) => c[0])).toEqual(["fin_receive_inventory", "fin_sell_inventory", "fin_adjust_inventory"]);
    expect(st.rpc[2]?.[1]).toEqual({ p_item: I, p_qty_delta: -1, p_period: P, p_reason: "damaged" });
  });

  it("the database refusal (not enough on hand) is said, not softened into a sale", async () => {
    st.rpcErr = { code: "P0001", message: "Only 6 are on hand" };
    const res = await POST(req({ action: "sell", itemId: I, qty: 10, periodId: P }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Only 6 are on hand/);
  });
});
