import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Review round 41, D2: after a stock posting got no answer, the page reads the caller's OWN movements of the item, so a
 * colleague's movement is never taken for the lost one.
 */
const st = vi.hoisted(() => ({
  user: { id: "u1" } as null | { id: string },
  filters: [] as Array<[string, string, unknown]>,
  table: "",
  columns: "",
  rows: [] as unknown[],
  error: null as null | { message: string },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: st.user } }) },
    from: (t: string) => {
      st.table = t;
      const b: Record<string, unknown> = {};
      b.select = (c: string) => ((st.columns = c), b);
      b.eq = (k: string, v: unknown) => (st.filters.push(["eq", k, v]), b);
      b.gte = (k: string, v: unknown) => (st.filters.push(["gte", k, v]), b);
      b.order = () => b;
      b.then = (res: (v: unknown) => unknown) => res({ data: st.rows, error: st.error });
      return b;
    },
  }),
}));

import { GET } from "../route";

const I = "11111111-1111-4111-8111-111111111111";
const get = (q: string) => GET(new NextRequest(`http://x/api/finance/inventory/movements?${q}`));

beforeEach(() => {
  st.user = { id: "u1" };
  st.filters = [];
  st.table = "";
  st.rows = [];
  st.error = null;
});

describe("GET /api/finance/inventory/movements", () => {
  it("reads only the caller's movements of the item, from a little before the press, and places the press on the server's clock", async () => {
    st.rows = [{ id: "m1", kind: "sale", qty: -1, unit_cost: 2, occurred_at: "2026-12-25T10:00:00Z" }];
    const t0 = Date.now();
    const res = await get(`item=${I}&ageMs=60000`);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.movements).toEqual(st.rows);
    expect(st.table).toBe("fin_inventory_movements");
    // The reason is read too, so a lost adjustment is matched on it as well as the change (sweep 2026-12-25).
    expect(st.columns.split(",").map((c) => c.trim())).toEqual(["id", "kind", "qty", "unit_cost", "occurred_at", "reason"]);
    expect(st.filters.filter((f) => f[0] === "eq")).toEqual([["eq", "item_id", I], ["eq", "created_by", "u1"]]);
    const pressAt = Date.parse(j.pressAt);
    expect(Math.abs(pressAt - (t0 - 60_000))).toBeLessThan(5_000);
    const since = Date.parse(String(st.filters.find((f) => f[0] === "gte")?.[2]));
    expect(pressAt - since).toBe(15 * 60_000);
  });

  it.each([["item=nope&ageMs=10"], [`item=${I}`], [`item=${I}&ageMs=-1`], [`item=${I}&ageMs=abc`], [`item=${I}&ageMs=${25 * 3600_000}`]])("refuses %s before any read", async (q) => {
    expect((await get(q)).status).toBe(400);
    expect(st.table).toBe("");
  });

  it("signed out is refused", async () => {
    st.user = null;
    expect((await get(`item=${I}&ageMs=0`)).status).toBe(401);
    expect(st.table).toBe("");
  });

  it("a failed read says so, never an empty list", async () => {
    st.error = { message: "boom" };
    const res = await get(`item=${I}&ageMs=0`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Could not read the stock movements." });
  });
});
