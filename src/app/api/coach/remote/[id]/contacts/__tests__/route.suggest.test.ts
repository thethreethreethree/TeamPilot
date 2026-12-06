import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/:id/contacts — E33 (Gong F8.3). Pinned: a named customer speaker suggests the one matching
 * account contact not yet on the call; an already-linked contact, two that fit, no name, or no account → no
 * suggestion; a failed names read means no suggestion and the panel still loads; names are read in the caller's company.
 */
const S1 = "11111111-1111-4111-8111-111111111111";
const st = vi.hoisted(() => ({
  linked: [] as unknown[],
  account: [] as unknown[],
  names: [] as unknown[],
  namesErr: null as unknown,
  decided: [] as unknown[],
  decidedErr: null as unknown,
  accountId: "a1" as string | null,
  eqs: [] as Array<[string, string, unknown]>,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => ({
  AccountReadError: class extends Error {},
  contactsOfCall: vi.fn(async () => st.linked),
  contactsOfAccount: vi.fn(async () => st.account),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "in"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), b);
      b.maybeSingle = async () =>
        table === "coaching_sessions" ? { data: { id: S1 }, error: null }
        : table === "remote_prospect_calls" ? { data: { prospect_id: "d1" }, error: null }
        : { data: { account_id: st.accountId }, error: null };
      b.then = (r: (v: unknown) => unknown) => r(table === "call_contacts_current" ? { data: st.decided, error: st.decidedErr } : { data: st.names, error: st.namesErr });
      return b;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async () => (await GET(new NextRequest("http://x/api"), { params: Promise.resolve({ id: S1 }) })).json();
const dana = { id: "c1", name: "Dana Lee", title: "VP", rank: 1, accountId: "a1" };
beforeEach(() => {
  st.linked = [];
  st.account = [dana, { id: "c2", name: "Sam Ortiz", title: null, rank: 0, accountId: "a1" }];
  st.names = [{ id: 2, speaker: "customer", name: "dana lee" }, { id: 1, speaker: "customer", name: "Someone" }];
  st.namesErr = null;
  st.decided = [];
  st.decidedErr = null;
  st.accountId = "a1";
  st.eqs = [];
});

describe("call contacts — suggest from the customer's name (E33)", () => {
  it("allowed: the latest customer name suggests the matching account contact, read in the caller's company", async () => {
    const j = await get();
    expect(j.suggested).toEqual({ id: "c1", name: "Dana Lee", title: "VP", speakerName: "dana lee" });
    expect(st.eqs).toContainEqual(["call_speaker_names", "company_id", "co1"]);
  });
  it("refused: already on the call, two that fit, no customer name, no account → no suggestion", async () => {
    st.linked = [dana];
    expect((await get()).suggested).toBeNull();
    st.linked = [];
    st.account = [dana, { ...dana, id: "c9" }];
    expect((await get()).suggested).toBeNull();
    st.account = [dana];
    st.names = [{ id: 1, speaker: "rep", name: "Dana Lee" }];
    expect((await get()).suggested).toBeNull();
    st.names = [{ id: 1, speaker: "customer", name: "Dana Lee" }];
    st.accountId = null;
    expect((await get()).suggested).toBeNull();
  });
  it("a failed names read: no suggestion, the panel still loads", async () => {
    st.namesErr = { message: "x" };
    const j = await get();
    expect(j.suggested).toBeNull();
    expect(j.contacts).toEqual([]);
  });
  it("refused: a contact answered 'Not them' on this call (linked=false) is not asked about again", async () => {
    st.decided = [{ contact_id: "c1" }];
    expect((await get()).suggested).toBeNull();
    expect(st.eqs).toContainEqual(["call_contacts_current", "session_id", S1]);
  });
  it("refused: if who was decided can't be read, no suggestion — and the panel still loads", async () => {
    st.decidedErr = { message: "x" };
    const j = await get();
    expect(j.suggested).toBeNull();
    expect(j.contacts).toEqual([]);
  });
});
