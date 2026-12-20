import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/remote/account-views (0410). Pinned: a tab can't carry search text (refused); a save is your own company and person; a removal is a row. */
const st = vi.hoisted(() => ({ inserts: [] as unknown[], count: 0, names: [] as string[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      let name: string | null = null;
      let head = false;
      b.select = (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), b);
      b.eq = (_c: string, v: string) => ((name = v), b);
      b.limit = () => b;
      b.then = (res: (v: unknown) => unknown) => res(head ? { count: st.count, error: null } : { data: st.names.filter((n) => n === name).map((n) => ({ name: n })), error: null });
      b.insert = async (row: unknown) => (st.inserts.push(row), { error: null });
      return b;
    },
  }),
}));
import { POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/account-views", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.inserts = [];
  st.count = 0;
  st.names = [];
});
describe("saved account tabs", () => {
  it("search text is never kept with a tab", async () => {
    expect((await post({ name: "Quiet", filters: { q: "Acme" } })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("saves your own; removes by a row", async () => {
    expect((await post({ name: "Quiet", filters: { quietDays: 30, openOnly: true, scope: "team" } })).status).toBe(200);
    expect(st.inserts[0]).toEqual({ company_id: "co1", user_id: "u1", name: "Quiet", filters: { quietDays: 30, openOnly: true, scope: "team" }, removed: false });
    // C-ACCT-09: the expansion filter is kept with the tab; a non-boolean is refused.
    expect((await post({ name: "Grow", filters: { expansion: true } })).status).toBe(200);
    expect(st.inserts[1]).toMatchObject({ name: "Grow", filters: { expansion: true } });
    expect((await post({ name: "Grow", filters: { expansion: "yes" } })).status).toBe(400);
    expect((await post({ name: "Churn", filters: { churn: "yes" } })).status).toBe(400);
    // C-ENG-29: Ready for a deal is kept with the tab; a non-boolean is refused.
    expect((await post({ name: "Ready", filters: { target: "yes" } })).status).toBe(400);
    expect((await post({ name: "Quiet", removed: true })).status).toBe(200);
    expect(st.inserts[2]).toMatchObject({ removed: true, filters: {} });
  });
  it("a 51st tab is refused with the reason; saving over one you have, or removing one, still works (Accounts review 2026-12-21)", async () => {
    st.count = 50;
    st.names = ["Quiet"];
    const r = await post({ name: "New one", filters: { openOnly: true } });
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(/50 saved tabs/);
    expect(st.inserts).toEqual([]);
    expect((await post({ name: "Quiet", filters: { openOnly: true } })).status).toBe(200);
    expect((await post({ name: "Other", removed: true })).status).toBe(200);
    expect(st.inserts).toHaveLength(2);
  });
});
