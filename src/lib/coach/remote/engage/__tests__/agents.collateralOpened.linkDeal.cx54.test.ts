import { describe, it, expect, vi } from "vitest";

/**
 * cx54 (survivor M20): fireCollateralOpened must run the agent on the LINK'S DEAL (collateral_links.prospect_id). The
 * existing test's fake answers remote_prospects_current with a deal whatever id is asked for, and never checks the run's
 * prospect_id, so passing link.id instead of link.prospect_id passed it — and in production no agent would ever act
 * (the deal read by a link id finds nothing, which the quiet path only logs).
 */
const st = vi.hoisted(() => ({ dealIdsAsked: [] as string[], runs: [] as Array<Record<string, unknown>> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the test passes its own client"); } }));
vi.mock("@/lib/coach/remote/webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("@/lib/coach/remote/revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    const eqs: Array<[string, unknown]> = [];
    for (const m of ["select", "is", "limit", "order", "in", "range"]) q[m] = () => q;
    q.eq = (c: string, v: unknown) => (eqs.push([c, v]), q);
    q.maybeSingle = async () => {
      if (table === "collateral_links") return { data: { id: "L1", company_id: "co1", prospect_id: "d1" }, error: null };
      if (table === "remote_prospects_current") {
        const id = String(eqs.find(([c]) => c === "id")?.[1]);
        st.dealIdsAsked.push(id);
        return { data: id === "d1" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 100 } : null, error: null };
      }
      return { data: null, error: null };
    };
    q.then = (r: (v: unknown) => unknown) => r(table === "agents" ? { data: [{ id: "a1", company_id: "co1", owner_id: "mgr", name: "Opened", trigger: { kind: "collateral_opened" }, actions: [{ kind: "notify", to: "rep" }] }], error: null } : { data: [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      if (table === "agent_runs") st.runs.push(row);
      const p = Promise.resolve({ error: null }) as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ maybeSingle: async () => ({ data: { id: "x" }, error: null }), single: async () => ({ data: { id: "x" }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
import { fireCollateralOpened } from "@/lib/coach/remote/engage/agents";

describe("fireCollateralOpened runs on the link's deal (cx54)", () => {
  it("reads and records the link's deal, d1", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await fireCollateralOpened(admin, "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9");
    expect(st.dealIdsAsked).toEqual(["d1"]);
    expect(st.runs).toHaveLength(1);
    expect(st.runs[0]).toMatchObject({ agent_id: "a1", prospect_id: "d1" });
    err.mockRestore();
  });
});
