import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/prospects/:pid/checklist (0482, C-DEAL-77). Pinned: the deal is read through the caller first;
 * the open items are the database's rss_stage_missing verdict; only gated stages are listed; switched-off and draft
 * trackers drop out; failures are 500s.
 */
const T1 = "22222222-2222-4222-8222-222222222222";
const T2 = "33333333-3333-4333-8333-333333333333";
const T3 = "44444444-4444-4444-8444-444444444444";
const st = vi.hoisted(() => ({ deal: { id: "d" } as unknown, stages: null as unknown, trackers: [] as unknown[], missing: [] as string[], rpcErr: null as unknown, calls: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async (_f: string, a: unknown) => (st.calls.push(a), { data: st.missing, error: st.rpcErr }) }) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? st.deal : { stages: st.stages }, error: null });
      q.then = (res: (v: unknown) => unknown) => res({ data: st.trackers, error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const get = (pid = PID) => GET(new NextRequest(`http://x/api/coach/remote/prospects/${pid}/checklist`), { params: Promise.resolve({ pid }) });
beforeEach(() => {
  st.deal = { id: PID };
  st.stages = [{ id: "s1", name: "Discovery", kind: "open" }, { id: "s2", name: "Contract", kind: "open", requires: [T1, T2, T3] }];
  st.trackers = [{ id: T1, name: "Anyone else", active: true, draft: false }, { id: T2, name: "Budget", active: true, draft: false }, { id: T3, name: "Old", active: false, draft: false }];
  st.missing = [T2];
  st.rpcErr = null;
  st.calls = [];
});

describe("deal stage checklist", () => {
  it("lists only gated stages, ticks from the database's verdict, switched-off trackers dropped", async () => {
    const j = await (await get()).json();
    expect(j).toEqual({ stages: [{ id: "s2", name: "Contract", items: [{ id: T1, name: "Anyone else", heard: true }, { id: T2, name: "Budget", heard: false }] }] });
    expect(st.calls).toEqual([{ p_prospect: PID, p_label: "Contract" }]);
  });
  it("a deal this person can't see is a 404, and the database is never asked", async () => {
    st.deal = null;
    expect((await get()).status).toBe(404);
    expect(st.calls).toEqual([]);
  });
  it("no checklist anywhere is an empty list; a failed check is a 500", async () => {
    st.stages = [{ id: "s1", name: "Discovery", kind: "open" }];
    expect(await (await get()).json()).toEqual({ stages: [] });
    st.stages = [{ id: "s2", name: "Contract", kind: "open", requires: [T1] }];
    st.rpcErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
});
