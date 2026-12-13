import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0487 (C-DEAL-54, C-DEAL-27): a real title change or a move off an account, saved as the caller, tells the reps of the
 * contact's open deals after the reply — with the account left and the saved event's id; a first title tells nobody;
 * a failed save tells nobody.
 */
const st = vi.hoisted(() => ({ prior: null as unknown, error: null as null | { code: string; message: string }, sent: [] as unknown[] }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/coach/remote/revenue/contactChange", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/revenue/contactChange")>()),
  sendContactChangeAlerts: vi.fn(async (_a: unknown, e: unknown) => (st.sent.push(e), 1)),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: t === "contacts" ? { id: "k", company_id: "co1" } : st.prior, error: null });
      q.insert = () => ({ select: () => ({ maybeSingle: async () => (st.error ? { data: null, error: st.error } : { data: { id: 42 }, error: null }) }) });
      return q;
    },
  }),
}));
import { POST } from "../route";

const CID = "11111111-1111-4111-8111-111111111111";
const A2 = "22222222-2222-4222-8222-222222222222";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/contacts/${CID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ cid: CID }) });
beforeEach(() => {
  st.prior = null;
  st.error = null;
  st.sent = [];
});

describe("contact changes tell the deals' reps", () => {
  it("a new title is a change; the first title is not", async () => {
    st.prior = { value: { text: "VP Sales" } };
    expect((await post({ kind: "title", value: "CRO" })).status).toBe(200);
    expect(st.sent).toEqual([{ companyId: "co1", contactId: CID, eventId: "42", change: "title", leftAccount: null, actor: "u1" }]);
    st.sent = [];
    st.prior = null;
    await post({ kind: "title", value: "CRO" });
    expect(st.sent).toEqual([]);
  });
  it("a move off an account carries the account left; a failed save tells nobody", async () => {
    st.prior = { value: { account_id: "acc-old" } };
    await post({ kind: "account", value: A2 });
    expect(st.sent).toEqual([{ companyId: "co1", contactId: CID, eventId: "42", change: "left", leftAccount: "acc-old", actor: "u1" }]);
    st.sent = [];
    st.error = { code: "42501", message: "rls" };
    expect((await post({ kind: "account", value: A2 })).status).toBe(500);
    expect(st.sent).toEqual([]);
  });
});
