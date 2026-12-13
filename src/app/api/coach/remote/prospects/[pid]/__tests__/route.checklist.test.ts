import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/prospects/:pid set stage, refused by 0482's checklist gate (C-DEAL-77). Pinned: the database's
 * refusal (RSG77) is a 409 naming the trackers it said are open, never a 500 or a silent save.
 */
const st = vi.hoisted(() => ({ insertError: null as unknown, trackers: [] as unknown[] }));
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
      q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", rep_id: "rep-1", company_id: "co1", status: "open", stage_label: "Discovery" } : null, error: null });
      q.then = (res: (v: unknown) => unknown) => res({ data: table === "keyword_trackers" ? st.trackers : [], error: null });
      q.insert = async () => ({ error: st.insertError });
      return q;
    },
  }),
}));
import { POST } from "../route";

const PID = "11111111-1111-4111-8111-111111111111";
const T1 = "22222222-2222-4222-8222-222222222222";
const post = (b: unknown) => POST(new Request(`http://x/api/coach/remote/prospects/${PID}`, { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never, { params: Promise.resolve({ pid: PID }) });
beforeEach(() => {
  st.insertError = null;
  st.trackers = [];
});

describe("a stage move the checklist refuses", () => {
  it("is a 409 naming what must still be heard", async () => {
    st.insertError = { code: "RSG77", message: "the stage checklist is not met", details: T1 };
    st.trackers = [{ id: T1, name: "Anyone else involved" }];
    const r = await post({ action: "set", kind: "stage", value: { status: "open", label: "Contract" } });
    expect(r.status).toBe(409);
    const j = (await r.json()) as { error: string; missing: string[] };
    expect(j.missing).toEqual(["Anyone else involved"]);
    expect(j.error).toMatch(/^Before Contract, this must be heard on one of the deal's calls: Anyone else involved\./);
  });
  it("any other failure stays a 500", async () => {
    st.insertError = { code: "XX000", message: "boom" };
    expect((await post({ action: "set", kind: "stage", value: { status: "open", label: "Contract" } })).status).toBe(500);
  });
});
