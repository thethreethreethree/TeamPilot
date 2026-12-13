import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/settings/api-keys: a key whose maker left the team is listed as stopped (review 2026-12-14). */
const st = vi.hoisted(() => ({ keys: [] as Array<Record<string, unknown>>, makers: [] as Array<Record<string, unknown>>, makerErr: false, eqs: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => ({ userId: "admin-1", companyId: "co1", isAdmin: true }) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.gte = () => q;
      q.order = () => q;
      q.in = async () => (st.makerErr ? { data: null, error: { message: "boom" } } : { data: st.makers, error: null });
      q.limit = (n: number) => (table === "api_keys" ? Promise.resolve({ data: st.keys, error: null }) : (void n, q));
      q.maybeSingle = async () => ({ data: null, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ count: 0, error: null });
      return q;
    },
  }),
}));

import { GET } from "../route";

const req = () => new Request("http://x/api/coach/remote/settings/api-keys") as never;
const key = (id: string, by: string) => ({ id, name: id, prefix: "els_x", scopes: ["read"], created_at: "2026-12-01T00:00:00Z", revoked_at: null, allowed_ips: null, created_by: by });

beforeEach(() => {
  st.keys = [];
  st.makers = [];
  st.makerErr = false;
  st.eqs = [];
});

describe("API keys list", () => {
  it("marks a key whose maker is removed or gone as stopped; an active maker's key is not", async () => {
    st.keys = [key("k1", "u-active"), key("k2", "u-removed"), key("k3", "u-gone")];
    st.makers = [{ id: "u-active", status: "active" }, { id: "u-removed", status: "removed" }];
    const res = await GET(req());
    expect(res.status).toBe(200);
    const { keys } = (await res.json()) as { keys: Array<{ id: string; makerLeft: boolean }> };
    expect(keys.map((k) => [k.id, k.makerLeft])).toEqual([["k1", false], ["k2", true], ["k3", true]]);
    expect(st.eqs).toContainEqual(["profiles", "company_id", "co1"]);
  });
  it("a failed maker read is a 500, never every key shown as live", async () => {
    st.keys = [key("k1", "u-active")];
    st.makerErr = true;
    expect((await GET(req())).status).toBe(500);
  });
});
