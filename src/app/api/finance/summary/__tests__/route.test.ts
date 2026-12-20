import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/finance/summary: only a missing ledger function/table reads as "not initialized". Any other failed read
 * is a 500, so a company with live books is never told they aren't set up (and offered Initialize).
 */
const st = vi.hoisted(() => ({ result: { data: null, error: null } as { data: unknown; error: unknown } }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => st.result,
  })),
}));
import { GET } from "../route";

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("finance summary", () => {
  it("a live ledger returns its summary", async () => {
    st.result = { data: { base_currency: "USD" }, error: null };
    expect(await (await GET()).json()).toEqual({ available: true, summary: { base_currency: "USD" } });
  });
  it("a missing ledger function is not initialized", async () => {
    st.result = { data: null, error: { code: "42883", message: "function fin_dashboard_summary() does not exist" } };
    const r = await GET();
    expect(r.status).toBe(200);
    expect((await r.json()).reason).toBe("not-initialized");
  });
  it("a timeout is a 500, never 'not set up'", async () => {
    st.result = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    const r = await GET();
    expect(r.status).toBe(500);
    expect((await r.json()).reason).toBeUndefined();
  });
});
