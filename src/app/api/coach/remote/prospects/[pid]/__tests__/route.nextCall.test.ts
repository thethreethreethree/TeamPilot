import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/prospects/:pid set next_call as the deal drawer sends it (RemotePipeline setNextCall):
 * value { date, time } (0325). Pinned because the body union once had no such shape, so every drawer save was a 400.
 */
const st = vi.hoisted(() => ({ inserts: [] as Array<{ table: string; row: unknown }> }));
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
      q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", rep_id: "rep-1", company_id: "co1" } : null, error: null });
      q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      q.insert = async (row: unknown) => (st.inserts.push({ table, row }), { error: null });
      return q;
    },
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const set = (value: unknown) =>
  POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify({ action: "set", kind: "next_call", value }), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
beforeEach(() => { st.inserts = []; });

describe("set the next call from the deal drawer", () => {
  it("a date with a time is stored as both", async () => {
    expect((await set({ date: "2026-12-20", time: "14:30" })).status).toBe(200);
    expect(st.inserts).toEqual([{ table: "remote_prospect_events", row: expect.objectContaining({ kind: "next_call", value: { date: "2026-12-20", time: "14:30" } }) }]);
  });
  it("a date with no time (the time input left empty) is stored as the date alone", async () => {
    expect((await set({ date: "2026-12-20", time: null })).status).toBe(200);
    expect(st.inserts[0]?.row).toEqual(expect.objectContaining({ value: { date: "2026-12-20" } }));
  });
  it("a cleared date, and the plain date string the call view sends, still work", async () => {
    expect((await set(null)).status).toBe(200);
    expect((await set("2026-12-21")).status).toBe(200);
  });
  it("an impossible date, a bad time, or an extra key is refused and nothing is stored", async () => {
    expect((await set({ date: "2026-02-31", time: "10:00" })).status).toBe(400);
    expect((await set({ date: "2026-12-20", time: "25:00" })).status).toBe(400);
    expect((await set({ date: "2026-12-20", time: "10:00", zone: "x" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
