import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * A vendor or customer name is unique per company (0123, 0131). After an add whose answer was lost, a second press of
 * the same name is refused in words that say the name is taken (supervisor round 39, broken 2), not a guess about
 * permission.
 */
const st = vi.hoisted(() => ({ error: null as null | { code?: string; message: string } }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co-A" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => (st.error ? { data: null, error: st.error } : { data: { id: "new1" }, error: null }) }) }),
    }),
  })),
}));
vi.spyOn(console, "error").mockImplementation(() => {});

import { POST as addVendor } from "../route";
import { POST as addCustomer } from "../../../ar/customers/route";

const req = (body: unknown) => new NextRequest("http://x/api/finance", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => { st.error = null; });

describe("a second add of the same name", () => {
  it("a vendor name already taken is refused as taken", async () => {
    st.error = { code: "23505", message: "duplicate key value violates unique constraint" };
    const r = await addVendor(req({ name: "Acme" }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "A vendor with this name already exists." });
  });
  it("a customer name already taken is refused as taken", async () => {
    st.error = { code: "23505", message: "duplicate key value violates unique constraint" };
    const r = await addCustomer(req({ name: "Acme" }));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "A customer with this name already exists." });
  });
  it("any other failure keeps its own sentence", async () => {
    st.error = { code: "42501", message: "permission denied" };
    const r = await addVendor(req({ name: "Acme" }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/finance-enter permission/);
  });
  it("a new name is added", async () => {
    expect((await addVendor(req({ name: "Acme" }))).status).toBe(200);
  });
});
