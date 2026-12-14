import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A new deal runs its agents (0486; Gong gap C-AI-59 "Accelerate pipeline agent"). Pinned: only "a new deal is added"
 * agents run; once per agent and deal (the claim — a retry never acts twice); a failed agents read never throws (the
 * deal is already saved).
 */
const st = vi.hoisted(() => ({ agents: [] as unknown[], claims: new Set<string>(), runs: [] as unknown[], keys: [] as string[], fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "order", "eq", "in", "range"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 100 } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r(table === "agents" && st.fail ? { data: null, error: { message: "down" } } : { data: table === "agents" ? st.agents : [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      const res = (() => {
        if (table === "agent_fires") {
          st.keys.push(String(row.fire_key));
          const k = `${row.agent_id}|${row.fire_key}`;
          if (st.claims.has(k)) return { error: { code: "23505", message: "dup" } };
          st.claims.add(k);
          return { error: null };
        }
        if (table === "agent_runs") st.runs.push(row);
        return { error: null };
      })();
      const p = Promise.resolve(res) as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ maybeSingle: async () => ({ data: { id: "x" }, error: null }), single: async () => ({ data: { id: "x" }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
import { dealCreatedFireKey, runAgentsForDealCreated } from "../agents";

const agent = (id: string, kind: string) => ({ id, company_id: "co1", owner_id: "mgr", name: "New lead", trigger: { kind }, actions: [{ kind: "notify", to: "rep" }] });
beforeEach(() => {
  st.agents = [];
  st.claims = new Set();
  st.runs = [];
  st.keys = [];
  st.fail = false;
});

describe("runAgentsForDealCreated (C-AI-59)", () => {
  it("runs only new-deal agents, once per agent and deal", async () => {
    st.agents = [agent("a1", "deal_created"), agent("a2", "call_linked")];
    await runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" });
    expect(st.keys).toEqual([dealCreatedFireKey("d1")]);
    expect(st.runs.length).toBe(1);
    expect(st.runs[0]).toMatchObject({ agent_id: "a1" });
    await runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" });
    expect(st.runs.length).toBe(1);
  });
  it("a failed agents read never throws", async () => {
    st.fail = true;
    await expect(runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" })).resolves.toBeUndefined();
    expect(st.runs).toEqual([]);
  });
});
