import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST do_not_contact (0465, C-ENG-23): stored as { on }; a clear the policy refuses (42501) is a 403 in words. */
const st = vi.hoisted(() => ({ inserts: [] as unknown[], error: null as null | { code: string; message: string } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: { id: "k", company_id: "co1" }, error: null });
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: st.error });
      return q;
    },
  }),
}));
import { POST } from "../route";

const CID = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/contacts/${CID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ cid: CID }) });
beforeEach(() => {
  st.inserts = [];
  st.error = null;
});

describe("do-not-contact on a contact", () => {
  it("is stored as an event { on }", async () => {
    expect((await post({ kind: "do_not_contact", value: true })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ contact_id: CID, company_id: "co1", kind: "do_not_contact", value: { on: true }, actor_id: "u1" });
  });
  it("a clear the policy refuses says only a manager can; a non-boolean is refused", async () => {
    st.error = { code: "42501", message: "rls" };
    const r = await post({ kind: "do_not_contact", value: false });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/Only a manager or admin/);
    expect((await post({ kind: "do_not_contact", value: "yes" })).status).toBe(400);
  });
});
