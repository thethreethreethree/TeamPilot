import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/flows — sharing a personal flow (0436/0437, Gong F24.6). Pinned: the list asks only for
 * usable flows (company, yours, shared with you now) and says who yours are shared with; sharing writes one row as you,
 * and the database's refusal reads as 404; you can't share with yourself; a failed shares read is a 500, not "nobody".
 */
const ME = "11111111-1111-4111-8111-111111111111";
const MATE = "22222222-2222-4222-8222-222222222222";
const F1 = "33333333-3333-4333-8333-333333333333";
const F2 = "44444444-4444-4444-8444-444444444444";
const st = vi.hoisted(() => ({
  flows: [] as unknown[],
  sharedWithMe: [] as unknown[],
  myShares: [] as unknown[],
  sharesErr: null as unknown,
  insertErr: null as unknown,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  calls: [] as Array<{ table: string; m: string; args: unknown[] }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  const filters: Array<[string, unknown[]]> = [];
  for (const m of ["select", "eq", "in", "order", "limit", "is", "or"]) b[m] = (...args: unknown[]) => { st.calls.push({ table, m, args }); filters.push([m, args]); return b; };
  // Paged reads (review 2026-12-14): the first page holds the rows.
  b.range = (from: number) => (from === 0 ? b : { then: (r: (v: unknown) => unknown) => r({ data: [], error: null }) });
  b.then = (r: (v: unknown) => unknown) => {
    if (table === "engage_flows") {
      const byId = filters.find(([m, a]) => m === "in" && a[0] === "id");
      const rows = st.flows as Array<{ id: string; is_company: boolean; owner_id: string }>;
      return r({ data: byId ? rows.filter((f) => (byId[1][1] as string[]).includes(f.id)) : rows.filter((f) => f.is_company || f.owner_id === ME), error: null });
    }
    const forMe = filters.some(([m, a]) => m === "eq" && a[0] === "user_id");
    if (forMe) return r({ data: st.sharedWithMe, error: null });
    return r({ data: st.myShares, error: st.sharesErr });
  };
  b.insert = (row: Record<string, unknown>) => {
    st.inserts.push({ table, row });
    return Promise.resolve({ error: st.insertErr });
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const get = () => GET(new NextRequest("http://x/api"));
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
beforeEach(() => {
  st.flows = [];
  st.sharedWithMe = [];
  st.myShares = [];
  st.sharesErr = null;
  st.insertErr = null;
  st.inserts = [];
  st.calls = [];
});

describe("flows list", () => {
  it("asks only for usable flows: company, yours, and those shared with you now (read by id in slices)", async () => {
    st.sharedWithMe = [{ flow_id: F2 }];
    expect((await get()).status).toBe(200);
    const or = st.calls.find((c) => c.table === "engage_flows" && c.m === "or");
    expect(or?.args[0]).toBe(`is_company.eq.true,owner_id.eq.${ME}`);
    expect(st.calls.some((c) => c.table === "engage_flows" && c.m === "in" && c.args[0] === "id" && (c.args[1] as string[]).join() === F2)).toBe(true);
    expect(st.calls.some((c) => c.table === "engage_flow_shares_current" && c.m === "eq" && c.args[0] === "shared" && c.args[1] === true)).toBe(true);
  });
  it("with nothing shared with you, the filter has no id list", async () => {
    await get();
    expect(st.calls.find((c) => c.table === "engage_flows" && c.m === "or")?.args[0]).toBe(`is_company.eq.true,owner_id.eq.${ME}`);
    expect(st.calls.some((c) => c.table === "engage_flows" && c.m === "in")).toBe(false);
  });
  it("says who your personal flows are shared with, and who owns a shared one", async () => {
    st.flows = [
      { id: F1, name: "Mine", is_company: false, steps: [], owner_id: ME, created_at: "2026-12-02T00:00:00Z" },
      { id: F2, name: "Theirs", is_company: false, steps: [], owner_id: MATE, created_at: "2026-12-01T00:00:00Z" },
    ];
    st.sharedWithMe = [{ flow_id: F2 }];
    st.myShares = [{ flow_id: F1, user_id: MATE }];
    const j = (await (await get()).json()) as { flows: Array<{ id: string; mine: boolean; ownerId: string; sharedWith: string[] }> };
    expect(j.flows[0]).toMatchObject({ id: F1, mine: true, sharedWith: [MATE] });
    expect(j.flows[1]).toMatchObject({ id: F2, mine: false, ownerId: MATE, sharedWith: [] });
  });
  it("a failed read of your shares is a 500, not 'shared with nobody'", async () => {
    st.flows = [{ id: F1, name: "Mine", is_company: false, steps: [], owner_id: ME }];
    st.sharesErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
});

describe("sharing", () => {
  it("writes one row as you, in your company", async () => {
    expect((await post({ share: F1, userId: MATE, shared: true })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "engage_flow_shares", row: { company_id: "co1", flow_id: F1, user_id: MATE, shared: true, shared_by: ME } }]);
  });
  it("stopping is a new row too (append-only)", async () => {
    expect((await post({ share: F1, userId: MATE, shared: false })).status).toBe(200);
    expect(st.inserts[0]!.row).toMatchObject({ shared: false });
  });
  it("you can't share with yourself — nothing written", async () => {
    expect((await post({ share: F1, userId: ME, shared: true })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("the database's refusal (not your flow, a company flow, an outsider) is 404", async () => {
    for (const code of ["42501", "P0001", "23503"]) {
      st.insertErr = { code, message: "no" };
      expect((await post({ share: F1, userId: MATE, shared: true })).status).toBe(404);
    }
  });
  it("any other failure is 500", async () => {
    st.insertErr = { code: "XX000", message: "down" };
    expect((await post({ share: F1, userId: MATE, shared: true })).status).toBe(500);
  });
});
