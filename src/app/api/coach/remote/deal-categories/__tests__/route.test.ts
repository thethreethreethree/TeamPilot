import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/deal-categories (0462): the database's policy and check are the gate; the route maps their answers. */
const st = vi.hoisted(() => ({ insertError: null as { code?: string; message: string } | null, rows: [] as unknown[], read: { data: null as unknown, error: null as unknown } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({
      select: () => ({ maybeSingle: async () => st.read }),
      insert: async (row: unknown) => (st.rows.push(row), { error: st.insertError }),
    }),
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.insertError = null;
  st.rows = [];
  st.read = { data: null, error: null };
});

describe("deal categories", () => {
  it("no list yet: the four base categories, said as not custom", async () => {
    const j = await (await GET(new NextRequest("http://x/api"))).json();
    expect(j.custom).toBe(false);
    expect(j.categories.map((c: { id: string }) => c.id)).toEqual(["commit", "best_case", "pipeline", "omitted"]);
  });
  it("a stored list that doesn't parse, or a failed read, is a 500 — never a silent default", async () => {
    st.read = { data: { categories: [{ id: "commit", name: "C", maps_to: "pipeline" }] }, error: null };
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
    st.read = { data: null, error: { message: "boom" } };
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("saves the whole list with company and actor from the session", async () => {
    const res = await post({ categories: [{ id: "must_win", name: " Must win ", maps_to: "commit" }] });
    expect(res.status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", categories: [{ id: "must_win", name: "Must win", maps_to: "commit" }], actor_id: "u1" }]);
  });
  it("a bad id or base never reaches the database; the database's refusals come back in words", async () => {
    expect((await post({ categories: [{ id: "Must Win", name: "X", maps_to: "commit" }] })).status).toBe(400);
    expect((await post({ categories: [{ id: "x", name: "X", maps_to: "maybe" }] })).status).toBe(400);
    expect(st.rows).toEqual([]);
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ categories: [{ id: "x", name: "X", maps_to: "commit" }] })).status).toBe(403);
    st.insertError = { code: "23514", message: "check" };
    expect((await post({ categories: [{ id: "x", name: "X", maps_to: "commit" }] })).status).toBe(400);
  });
});
