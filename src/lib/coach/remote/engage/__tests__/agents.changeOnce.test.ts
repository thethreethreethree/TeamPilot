import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A stage or field change runs its agents once (review 2026-12-20). Pinned: two runs of the same change (a double save
 * sharing one fire key) act once; a different change (another key) acts again; with no key the run is unclaimed, as before.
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
import { changeFireKey, runAgentsForFieldChanged, runAgentsForStage } from "../agents";

const won = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Won", trigger: { kind: "deal_stage", status: "won" }, actions: [{ kind: "notify", to: "rep" }] };
const amount = { id: "a2", company_id: "co1", owner_id: "mgr", name: "Amount", trigger: { kind: "field_changed", field: "amount" }, actions: [{ kind: "notify", to: "rep" }] };
beforeEach(() => {
  st.agents = [];
  st.claims = new Set();
  st.runs = [];
  st.keys = [];
  st.fail = false;
});

describe("stage and field agents run once per change", () => {
  it("a double save of the same stage change acts once; reaching it again from another state acts again", async () => {
    st.agents = [won];
    const k1 = changeFireKey("d1", "stage", 41, "won:");
    await runAgentsForStage(admin, { companyId: "co1", prospectId: "d1", status: "won", label: null, fireKey: k1 });
    await runAgentsForStage(admin, { companyId: "co1", prospectId: "d1", status: "won", label: null, fireKey: k1 });
    expect(st.runs.length).toBe(1);
    expect(st.runs[0]).toMatchObject({ agent_id: "a1", fire_key: k1 });
    await runAgentsForStage(admin, { companyId: "co1", prospectId: "d1", status: "won", label: null, fireKey: changeFireKey("d1", "stage", 57, "won:") });
    expect(st.runs.length).toBe(2);
  });
  it("a double save of the same field change acts once", async () => {
    st.agents = [amount];
    const k = changeFireKey("d1", "amount", 12, "6000");
    await runAgentsForFieldChanged(admin, { companyId: "co1", prospectId: "d1", field: "amount", fireKey: k });
    await runAgentsForFieldChanged(admin, { companyId: "co1", prospectId: "d1", field: "amount", fireKey: k });
    expect(st.keys).toEqual([k, k]);
    expect(st.runs.length).toBe(1);
  });
  it("with no key (the before-read failed) the run is unclaimed, as before", async () => {
    st.agents = [amount];
    await runAgentsForFieldChanged(admin, { companyId: "co1", prospectId: "d1", field: "amount" });
    expect(st.keys).toEqual([]);
    expect(st.runs.length).toBe(1);
  });
  it("the key fits the 200-character column", () => {
    expect(changeFireKey("d1", "field:f", 3, "x".repeat(500)).length).toBe(200);
  });
});
