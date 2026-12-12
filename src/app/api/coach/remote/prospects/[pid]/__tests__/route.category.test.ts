import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/prospects/:pid set forecast_category with a company entry (0462; C-FCST-06). Pinned: the label
 * is stored only when it is on the company's list now and maps to the category sent; a stale pick is a 409 in words.
 */
const st = vi.hoisted(() => ({ inserts: [] as Array<{ table: string; row: unknown }>, list: null as unknown }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "neq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({
        data: table === "remote_prospects_current" ? { id: "d1", rep_id: "rep-1", company_id: "co1" } : table === "deal_category_list_current" ? (st.list ? { categories: st.list } : null) : null,
        error: null,
      });
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      q.insert = async (row: unknown) => (st.inserts.push({ table, row }), { error: null });
      return q;
    },
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
const set = (value: unknown) => post({ action: "set", kind: "forecast_category", value });
beforeEach(() => {
  st.inserts = [];
  st.list = [{ id: "commit", name: "Commit", maps_to: "commit" }, { id: "must_win", name: "Must win", maps_to: "commit" }];
});

describe("set a forecast category with a company entry", () => {
  it("an entry on the list that maps to the category is stored with its label", async () => {
    expect((await set({ category: "commit", reason: "budget_approved", label: "must_win" })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "remote_prospect_events", row: expect.objectContaining({ kind: "forecast_category", value: { category: "commit", reason: "budget_approved", label: "must_win" } }) }]);
  });
  it("an entry not on the list, or mapped to another category, is refused (409); nothing stored", async () => {
    expect((await set({ category: "best_case", reason: "other", label: "must_win" })).status).toBe(409);
    expect((await set({ category: "commit", reason: "other", label: "gone" })).status).toBe(409);
    st.list = null;
    expect((await set({ category: "commit", reason: "other", label: "must_win" })).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("no label: the base category as before; a label in the wrong shape is a 400", async () => {
    expect((await set({ category: "pipeline", reason: "other" })).status).toBe(200);
    expect((await set({ category: "commit", reason: "other", label: "Must Win" })).status).toBe(400);
  });
});
