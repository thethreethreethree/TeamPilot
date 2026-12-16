import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/accounts/:aid — one account. GET: an account the caller can't see is a 404, opted-out contacts are
 * marked (null when that couldn't be checked), a failed read is a 500. POST rename: the caller must see the account
 * first, a name another account has is a 409.
 */
const AID = "00000000-0000-4000-8000-000000000001";
const st = vi.hoisted(() => ({
  detail: null as unknown,
  detailThrows: false,
  optOut: new Set<string>() as Set<string> | "failed",
  seen: true as boolean,
  seenErr: false,
  rename: { data: true as boolean | null, error: null as null | { message: string } },
  rpcCalls: [] as unknown[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (st.seenErr ? { data: null, error: { message: "x" } } : { data: st.seen ? { id: AID } : null, error: null }) }) }) }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async (_n: string, args: unknown) => (st.rpcCalls.push(args), st.rename) }) }));
vi.mock("@/lib/coach/remote/engage/optOut", () => ({ optedOutContacts: vi.fn(async () => st.optOut) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => {
  class AccountReadError extends Error {}
  return {
    AccountReadError,
    accountDetail: vi.fn(async () => {
      if (st.detailThrows) throw new AccountReadError("boom");
      return st.detail;
    }),
  };
});
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const params = (aid = AID) => ({ params: Promise.resolve({ aid }) });
const get = (aid = AID) => GET(new NextRequest(`http://x/api/coach/remote/accounts/${aid}`), params(aid));
const post = (body: unknown, aid = AID) => POST(new NextRequest(`http://x/api/coach/remote/accounts/${aid}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }), params(aid));
const detail = { account: { id: AID, name: "Acme" }, deals: [], contacts: [{ id: "c1", name: "Dana" }, { id: "c2", name: "Lee" }], timeline: [] };

beforeEach(() => {
  Object.assign(st, { detail, detailThrows: false, optOut: new Set(["c2"]), seen: true, seenErr: false, rename: { data: true, error: null }, rpcCalls: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET one account", () => {
  it("marks the contacts who asked not to be contacted", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.contacts.map((c: { id: string; doNotContact: boolean | null }) => [c.id, c.doNotContact])).toEqual([["c1", false], ["c2", true]]);
  });
  it("an unchecked opt-out list reads as unknown, never as cleared", async () => {
    st.optOut = "failed";
    const j = await (await get()).json();
    expect(j.contacts.every((c: { doNotContact: unknown }) => c.doNotContact === null)).toBe(true);
  });
  it("an account the caller can't see, or a malformed id, is a 404", async () => {
    st.detail = null;
    expect((await get()).status).toBe(404);
    expect((await get("not-a-uuid")).status).toBe(404);
  });
  it("a failed read is a 500 without the error text", async () => {
    st.detailThrows = true;
    const r = await get();
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("boom");
  });
});

describe("POST rename", () => {
  it("renames an account the caller can see, as the caller in their company", async () => {
    const r = await post({ name: "  Acme Corp " });
    expect(r.status).toBe(200);
    expect(st.rpcCalls).toEqual([{ p_company: "co1", p_actor: "u1", p_account: AID, p_name: "Acme Corp" }]);
  });
  it("an account the caller can't see is a 404 and nothing is renamed", async () => {
    st.seen = false;
    expect((await post({ name: "X" })).status).toBe(404);
    expect(st.rpcCalls).toEqual([]);
  });
  it("a name another account has is a 409", async () => {
    st.rename = { data: false, error: null };
    const r = await post({ name: "Taken" });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("Another account already has that name.");
  });
  it("an empty name is refused before any write", async () => {
    expect((await post({ name: "   " })).status).toBe(400);
    expect(st.rpcCalls).toEqual([]);
  });
  it("a failed visibility check or rename is a 500", async () => {
    st.seenErr = true;
    expect((await post({ name: "X" })).status).toBe(500);
    st.seenErr = false;
    st.rename = { data: null, error: { message: "x" } };
    expect((await post({ name: "X" })).status).toBe(500);
  });
});
