import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST /:id/feature-requests (0488): saved as the caller with their company; a refusal is a 404; bad input a 400. */
const st = vi.hoisted(() => ({ inserts: [] as unknown[], error: null as null | { code: string; message: string }, line: { data: [{ seq: 1 }] as unknown, error: null as null | { message: string } } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.limit = async () => (t === "coaching_transcript_segments_current" ? st.line : { data: [], error: null });
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: st.error });
      return q;
    },
  }),
}));
import { POST } from "../route";
const S = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown, id = S) => POST(new Request(`http://x/api`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ id }) });
beforeEach(() => {
  st.inserts = [];
  st.error = null;
  st.line = { data: [{ seq: 1 }], error: null };
});

describe("filing a feature request", () => {
  it("saves the line, its time and the words as the caller", async () => {
    expect((await post({ seq: 4, atMs: 12000, title: " Bulk export " })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "co1", session_id: S, seq: 4, at_ms: 12000, title: "Bulk export", actor_id: "u1" }]);
  });
  it("a call the caller can't open is a 404; empty or long words and a bad id are refused", async () => {
    st.error = { code: "42501", message: "rls" };
    expect((await post({ seq: 1, title: "x" })).status).toBe(404);
    st.error = null;
    expect((await post({ seq: 1, title: "  " })).status).toBe(400);
    expect((await post({ seq: 1, title: "x".repeat(121) })).status).toBe(400);
    expect((await post({ seq: 1, title: "x" }, "nope")).status).toBe(404);
    expect(st.inserts).toHaveLength(1);
  });
  it("the line must be on the call (0490): none is a 404, a failed read a 500, and nothing is saved", async () => {
    st.line = { data: [], error: null };
    const r = await post({ seq: 99, title: "Bulk export" });
    expect(r.status).toBe(404);
    expect((await r.json()).error).toMatch(/line isn't on this call/);
    st.line = { data: null, error: { message: "boom" } };
    expect((await post({ seq: 1, title: "Bulk export" })).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("the words '[erased]' are refused — the list reads them as an erased request", async () => {
    expect((await post({ seq: 1, title: " [Erased] " })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
