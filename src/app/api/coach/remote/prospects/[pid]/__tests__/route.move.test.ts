import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/prospects/:pid { action: "move", toRep } (0457; R13 "Move whole deal"). Pinned: the move is
 * the database's rss_move_deal, called through the CALLER's client (so it decides as them); its refusals come back in
 * its own words — not allowed 403, not possible 409 — and anything else is a 500, never a quiet success.
 */
const st = vi.hoisted(() => ({ rpcs: [] as Array<{ fn: string; args: unknown }>, rpcResult: { data: 2 as unknown, error: null as { code: string; message: string } | null } }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "admin-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => { throw new Error("the move must not use the service role"); }) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", rep_id: "rep-1", company_id: "co1" } : null, error: null });
      return q;
    },
    rpc: async (fn: string, args: unknown) => (st.rpcs.push({ fn, args }), st.rpcResult),
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const TO = "22222222-2222-4222-8222-222222222222";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
beforeEach(() => {
  st.rpcs = [];
  st.rpcResult = { data: 2, error: null };
});

describe("move a deal to another rep", () => {
  it("calls rss_move_deal as the caller and says how many to-dos moved", async () => {
    const r = await post({ action: "move", toRep: TO });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, todosMoved: 2 });
    expect(st.rpcs).toEqual([{ fn: "rss_move_deal", args: { p_prospect: PID, p_to: TO } }]);
  });
  it("not allowed: 403 in the database's words", async () => {
    st.rpcResult = { data: null, error: { code: "42501", message: "move deal: only a company admin can move a deal" } };
    const r = await post({ action: "move", toRep: TO });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe("Only a company admin can move a deal.");
  });
  it("not possible (same rep, removed member): 409 in its words", async () => {
    st.rpcResult = { data: null, error: { code: "23514", message: "move deal: they are already the deal's rep" } };
    const r = await post({ action: "move", toRep: TO });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("They are already the deal's rep.");
  });
  it("any other failure: 500, never ok", async () => {
    st.rpcResult = { data: null, error: { code: "XX000", message: "boom" } };
    expect((await post({ action: "move", toRep: TO })).status).toBe(500);
  });
  it("a bad rep id is refused before the database: 400", async () => {
    expect((await post({ action: "move", toRep: "nobody" })).status).toBe(400);
    expect(st.rpcs).toEqual([]);
  });
});
