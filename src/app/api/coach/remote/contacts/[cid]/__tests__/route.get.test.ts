import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/contacts/:cid (C-ACCT-13): 401 signed out, 404 unseen or malformed, 500 on a failed read. */
const st = vi.hoisted(() => ({ auth: { userId: "u1", companyId: "co1" } as unknown, result: null as unknown, throwIt: false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
const dnc = vi.hoisted(() => ({ out: new Set<string>() as Set<string> | "failed" }));
vi.mock("@/lib/coach/remote/engage/optOut", () => ({ optedOutContacts: vi.fn(async () => dnc.out) }));
vi.mock("@/lib/coach/remote/revenue/accounts", async (orig) => {
  const real = await orig<typeof import("@/lib/coach/remote/revenue/accounts")>();
  return { ...real, contactDetail: vi.fn(async () => { if (st.throwIt) throw new real.AccountReadError("boom"); return st.result; }) };
});
import { GET } from "../route";

const CID = "11111111-1111-4111-8111-111111111111";
const call = (cid = CID) => GET(new Request(`http://x/api/coach/remote/contacts/${cid}`) as never, { params: Promise.resolve({ cid }) });
beforeEach(() => {
  st.auth = { userId: "u1", companyId: "co1" };
  st.result = { contact: { id: CID }, doNotContactFlag: null };
  dnc.out = new Set();
  st.throwIt = false;
});

describe("one contact", () => {
  it("returns the contact the caller can see", async () => {
    const r = await call();
    expect(r.status).toBe(200);
    expect((await r.json()).contact.id).toBe(CID);
  });
  it("0465: carries the do-not-contact verdict beside the contact's own flag; unchecked is null", async () => {
    st.result = { contact: { id: CID }, doNotContactFlag: null };
    dnc.out = new Set([CID]);
    expect((await (await call()).json()).doNotContact).toEqual({ flag: null, optedOut: true });
    dnc.out = "failed";
    expect((await (await call()).json()).doNotContact).toEqual({ flag: null, optedOut: null });
  });
  it("signed out 401; malformed or unseen 404; a failed read 500", async () => {
    expect((await call("nope")).status).toBe(404);
    st.result = null;
    expect((await call()).status).toBe(404);
    st.throwIt = true;
    expect((await call()).status).toBe(500);
    st.auth = null;
    expect((await call()).status).toBe(401);
  });
});
