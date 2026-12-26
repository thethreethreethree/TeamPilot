import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * A person's own deal fields (C-DEAL-63, 0600). Pinned: signed-out, a bad id and a deal the caller can't open are
 * refused; every read and write names the caller as owner and goes through the caller's own client (owner-only RLS is
 * the guard, proven by scripts/sql/probes/0600); a press sent again with its key writes nothing twice; a change made
 * from an older list is refused as changed; values are in the field's type; and nothing outside this route, its lib and
 * the erasure paths reads these tables (no manager view, export, agent, Ask or AI prompt).
 */
type Row = Record<string, unknown>;
const st = vi.hoisted(() => ({
  auth: { userId: "u1", companyId: "co1" } as unknown,
  deal: { id: "d" } as unknown,
  sets: [] as Row[],
  values: [] as Row[],
  inserts: [] as Array<{ t: string; row: Row }>,
  ownerEq: [] as Array<{ t: string; owner: unknown }>,
  insertErr: null as null | { code: string; message: string },
  failRead: "" as string,
  failCode: "XX",
  insertLands: false,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const callerDb = {
  from: (t: string) => {
    const filters: Array<[string, unknown]> = [];
    let ins: unknown[] | null = null;
    const rows = (): Row[] => {
      const src = t === "personal_deal_field_sets" ? st.sets : t === "personal_deal_field_values" ? st.values : [];
      return src.filter((r) => filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r[c]) : r[c] === v)));
    };
    const result = () => {
      if (st.failRead === t) return { data: null, error: { code: st.failCode, message: "boom" } };
      if (t === "remote_prospects_current") return { data: st.deal, error: null };
      if (t === "personal_deal_fields_current") {
        const mine = st.sets.filter((r) => filters.every(([c, v]) => r[c] === v)).sort((a, b) => Number(b.id) - Number(a.id))[0];
        return { data: mine ? { id: mine.id, fields: mine.fields } : null, error: null };
      }
      if (t === "personal_deal_field_values_live") {
        const latest = new Map<string, Row>();
        for (const r of st.values.filter((r) => filters.every(([c, v]) => (Array.isArray(v) ? v.includes(r.field_id) : r[c] === v)))) latest.set(`${r.field_id}|${r.field_type}`, r);
        return { data: [...latest.values()], error: null };
      }
      return { data: rows(), error: null };
    };
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = (c: string, v: unknown) => {
      if (c === "owner_id") st.ownerEq.push({ t, owner: v });
      filters.push([c, v]);
      return b;
    };
    b.in = (c: string, v: unknown[]) => (filters.push([c, v]), b);
    b.limit = async () => result();
    b.order = () => b;
    b.range = async () => result();
    b.maybeSingle = async () => result();
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(ins ? null : result()).then(res);
    b.insert = async (row: Row) => {
      ins = [row];
      const list0 = t === "personal_deal_field_sets" ? st.sets : st.values;
      // The same press sent twice at once: the other copy's row is there, and this insert hits the unique key.
      if (st.insertErr && st.insertLands) list0.push({ id: list0.length + 1, ...row });
      if (st.insertErr) return { error: st.insertErr };
      st.inserts.push({ t, row });
      const list = t === "personal_deal_field_sets" ? st.sets : st.values;
      list.push({ id: list.length + 1, ...row });
      return { error: null };
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { fieldIdOfKey } from "@/lib/coach/remote/revenue/personalFields";

const ID = "11111111-1111-4111-8111-111111111111";
const K1 = "aaaaaaaa-0000-4000-8000-000000000001";
const K2 = "aaaaaaaa-0000-4000-8000-000000000002";
const P = (v = ID) => ({ params: Promise.resolve({ pid: v }) });
const get = async (q = "", v?: string) => { const r = await GET(new NextRequest(`http://x/api${q}`), P(v)); return { status: r.status, j: await r.json() }; };
const post = async (body: unknown, v?: string) => {
  const r = await POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), P(v));
  return { status: r.status, j: await r.json() };
};

beforeEach(() => {
  st.auth = { userId: "u1", companyId: "co1" };
  st.deal = { id: ID };
  st.sets = [];
  st.values = [];
  st.inserts = [];
  st.ownerEq = [];
  st.insertErr = null;
  st.failRead = "";
  st.failCode = "XX";
  st.insertLands = false;
});

describe("my-fields route", () => {
  it("refuses signed-out, a bad id and a deal the caller can't open", async () => {
    st.auth = null;
    expect((await get()).status).toBe(401);
    expect((await post({ action: "clear", key: K1, fieldId: "f1" })).status).toBe(401);
    st.auth = { userId: "u1", companyId: "co1" };
    expect((await get("", "nope")).status).toBe(404);
    st.deal = null;
    expect(await get()).toEqual({ status: 404, j: { error: "Deal not found." } });
    expect((await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" })).status).toBe(404);
    expect(st.inserts).toEqual([]);
  });

  it("adds a field as the caller, from the list it was made from, then a value in its type", async () => {
    const a = await post({ action: "add", key: K1, base: null, name: " Champion ", type: "text" });
    expect(a).toEqual({ status: 200, j: { ok: true } });
    expect(st.inserts[0]).toEqual({ t: "personal_deal_field_sets", row: { company_id: "co1", owner_id: "u1", prev_id: null, fields: [{ id: fieldIdOfKey(K1), name: "Champion", type: "text" }], client_key: K1 } });
    const g = await get();
    expect(g.j).toEqual({ available: true, listId: 1, fields: [{ id: fieldIdOfKey(K1), name: "Champion", type: "text" }], values: [] });
    const w = await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "Betty" });
    expect(w.status).toBe(200);
    expect(st.inserts[1]!.row).toMatchObject({ owner_id: "u1", prospect_id: ID, field_type: "text", action: "write", value: { text: "Betty" }, client_key: K2 });
    expect((await get()).j.values).toEqual([{ fieldId: fieldIdOfKey(K1), value: { text: "Betty" }, at: undefined }]);
    // Every read and write of these tables named the caller as owner.
    expect(st.ownerEq.length).toBeGreaterThan(0);
    expect(st.ownerEq.every((x) => x.owner === "u1")).toBe(true);
  });

  it("a press sent again with the same key writes nothing twice", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    const again = await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    expect(again).toEqual({ status: 200, j: { ok: true, already: true } });
    expect(st.inserts).toHaveLength(1);
    expect((await get(`?key=${K1}`)).j).toEqual({ landed: true });
    expect((await get(`?key=${K2}`)).j).toEqual({ landed: false });
  });

  it("a change made from an older list is refused as changed, and so is a field no longer on it", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    const stale = await post({ action: "add", key: K2, base: null, name: "Budget", type: "number" });
    expect(stale.status).toBe(409);
    expect(stale.j.changed).toBe(true);
    expect((await post({ action: "write", key: K2, fieldId: "gone", value: "x" })).j.changed).toBe(true);
    expect(st.inserts).toHaveLength(1);
  });

  it("a unique-key refusal that isn't this press says changed; one that is this press says already", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    st.insertErr = { code: "23505", message: "dup" };
    expect((await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "x" })).j).toEqual({ error: expect.stringMatching(/changed/), changed: true });
    st.insertErr = { code: "42501", message: "rls" };
    expect((await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "x" })).status).toBe(409);
  });

  it("a value that doesn't fit its type is refused in words, and a removed field goes from the list", async () => {
    await post({ action: "add", key: K1, base: null, name: "When", type: "date" });
    expect(await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "2026-02-30" })).toEqual({ status: 400, j: { error: "Give a real date." } });
    const r = await post({ action: "remove", key: K2, base: 1, fieldId: fieldIdOfKey(K1) });
    expect(r.status).toBe(200);
    expect(st.inserts[1]!.row).toMatchObject({ prev_id: 1, fields: [] });
  });

  // Review round 47 (mutation survivors F9, F3, F7, F10).
  it("a deal shows only its own values, never the same field's value on another deal", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    const f = fieldIdOfKey(K1);
    st.values.push({ id: 90, company_id: "co1", owner_id: "u1", prospect_id: "22222222-2222-4222-8222-222222222222", field_id: f, field_type: "text", action: "write", value: { text: "Other deal" }, created_at: "t2" });
    expect((await get()).j.values).toEqual([]);
    await post({ action: "write", key: K2, fieldId: f, value: "This deal" });
    expect((await get()).j.values).toEqual([{ fieldId: f, value: { text: "This deal" }, at: undefined }]);
  });

  it("a value press sent twice at once: the copy that hits the unique key answers already, not changed", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    st.insertErr = { code: "23505", message: "dup" };
    st.insertLands = true;
    expect(await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "x" })).toEqual({ status: 200, j: { ok: true, already: true } });
  });

  it("the read-back finds a saved value's press, not only a list change", async () => {
    await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" });
    expect((await get(`?key=${K2}`)).j).toEqual({ landed: false });
    await post({ action: "write", key: K2, fieldId: fieldIdOfKey(K1), value: "x" });
    expect((await get(`?key=${K2}`)).j).toEqual({ landed: true });
  });

  it("before the tables exist the panel is not offered (available: false), and a save says so", async () => {
    st.failRead = "personal_deal_fields_current";
    st.failCode = "PGRST205";
    expect(await get()).toEqual({ status: 200, j: { available: false } });
    expect(await post({ action: "add", key: K1, base: null, name: "Champion", type: "text" })).toEqual({ status: 503, j: { error: "Your own fields are not available on this account yet." } });
  });

  it("a failed read is a 500, never an empty list", async () => {
    st.failRead = "personal_deal_fields_current";
    expect((await get()).status).toBe(500);
    st.failRead = "personal_deal_field_sets";
    expect((await get(`?key=${K1}`)).status).toBe(500);
  });

  it("the route never uses the service role, and only the route, its lib and the erasure paths name these tables", () => {
    const route = readFileSync(join(process.cwd(), "src/app/api/coach/remote/prospects/[pid]/my-fields/route.ts"), "utf8");
    expect(route).not.toMatch(/createAdminClient|supabase\/admin/);
    const allowed = new Set([
      "src/app/api/coach/remote/prospects/[pid]/my-fields/route.ts",
      "src/app/api/coach/remote/erasure/export/route.ts",
    ]);
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (n === "__tests__" || n === "node_modules") continue;
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(n) && /personal_deal_field/.test(readFileSync(p, "utf8"))) hits.push(p.slice(process.cwd().length + 1));
      }
    };
    walk(join(process.cwd(), "src"));
    expect(hits.filter((h) => !allowed.has(h))).toEqual([]);
  });
});
