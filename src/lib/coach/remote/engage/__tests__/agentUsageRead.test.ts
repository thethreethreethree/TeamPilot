import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({ rpcArgs: null as unknown, rpcRows: [] as unknown[], rpcFail: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (_fn: string, args: unknown) => {
      const q = { order: () => q, range: async () => ((st.rpcArgs = args), st.rpcFail ? { data: null, error: { message: "down" } } : { data: st.rpcRows, error: null }) };
      return q;
    },
  }),
}));
import { readEngineUse, readTriggerRate, MATCH_CAP } from "../agentUsageRead";

/** Caller's client: agents they see and a run count per agent (filters recorded). */
function callerDb(agents: Array<{ id: string; trigger: unknown }>, runs: Record<string, number>, fail = "") {
  const filters: Array<Array<[string, unknown]>> = [];
  return {
    filters,
    from: (t: string) => {
      const f: Array<[string, unknown]> = [];
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.order = () => b;
      b.range = async () => (fail === t ? { data: null, error: { message: "down" } } : { data: agents, error: null });
      b.eq = (c: string, v: unknown) => (f.push([c, v]), b);
      b.is = (c: string, v: unknown) => (f.push([c, v]), b);
      b.gte = (c: string, v: unknown) => {
        f.push([c, v]);
        filters.push(f);
        const id = String(f.find(([c2]) => c2 === "agent_id")?.[1]);
        return Promise.resolve(fail === t ? { count: null, error: { message: "down" } } : { count: runs[id] ?? 0, error: null });
      };
      return b;
    },
  };
}
beforeEach(() => { st.rpcArgs = null; st.rpcRows = []; st.rpcFail = false; });

describe("readEngineUse", () => {
  it("sums only the four agent-step engines, pinned to the company", async () => {
    st.rpcRows = [
      { month: "2026-12-01", engine: "rss_deal_brief", calls: 3, input_tokens: 300, output_tokens: 30 },
      { month: "2026-11-01", engine: "rss_deal_brief", calls: "2", input_tokens: "200", output_tokens: "20" },
      { month: "2026-12-01", engine: "rss_call_brief", calls: 99, input_tokens: 9, output_tokens: 9 },
    ];
    const u = await readEngineUse("co1", "2026-09-27T00:00:00Z");
    expect(st.rpcArgs).toEqual({ p_company: "co1", p_from: "2026-09-27T00:00:00Z" });
    expect([...u!.entries()]).toEqual([["rss_deal_brief", { calls: 5, inputTokens: 500, outputTokens: 50 }]]);
    st.rpcFail = true;
    expect(await readEngineUse("co1", "x")).toBeNull();
  });
});

describe("readTriggerRate", () => {
  it("the busiest agent with the same trigger is the rate, never the sum; tests and approval runs left out", async () => {
    const db = callerDb([{ id: "a1", trigger: { kind: "deal_stage", status: "won" } }, { id: "a2", trigger: { status: "won", kind: "deal_stage", when: { min_amount: 1 } } }, { id: "a3", trigger: { kind: "deal_created" } }], { a1: 12, a2: 30, a3: 500 });
    expect(await readTriggerRate(db as never, { kind: "deal_stage", status: "won" }, "since")).toEqual({ runs: 30, agents: 2, capped: false });
    expect(db.filters[0]).toEqual([["agent_id", "a1"], ["test", false], ["approves_run", null], ["created_at", "since"]]);
  });

  it("no agent with this trigger: no rate; a failed read is null, never zero", async () => {
    expect(await readTriggerRate(callerDb([{ id: "a3", trigger: { kind: "deal_created" } }], {}) as never, { kind: "call_linked" }, "s")).toEqual({ runs: null, agents: 0, capped: false });
    expect(await readTriggerRate(callerDb([], {}, "agents") as never, { kind: "call_linked" }, "s")).toBeNull();
    expect(await readTriggerRate(callerDb([{ id: "a1", trigger: { kind: "call_linked" } }], {}, "agent_runs") as never, { kind: "call_linked" }, "s")).toBeNull();
  });

  it("counts at most the newest MATCH_CAP matching agents and says so", async () => {
    const many = Array.from({ length: MATCH_CAP + 3 }, (_, i) => ({ id: `a${i}`, trigger: { kind: "call_linked" } }));
    const db = callerDb(many, {});
    expect(await readTriggerRate(db as never, { kind: "call_linked" }, "s")).toEqual({ runs: 0, agents: MATCH_CAP + 3, capped: true });
    expect(db.filters).toHaveLength(MATCH_CAP);
  });
});
