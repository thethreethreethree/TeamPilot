import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 56: runAgent records a failed read or a refused claim and returns rather than throwing, so the nightly
 * run marked the company done and a close date or next call due that day was lost. Each such answer now carries
 * failedBeforeActing, which the nightly run turns into a retry. Also: agents that fill AI fields or read the playbook run
 * one after another, like the category agents, since each skips a read the same as the one standing.
 */
const st = vi.hoisted(() => ({
  dealErr: false,
  canSeeErr: false,
  policyErr: false,
  claimThrows: false,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: vi.fn() }));
import { runAgent, runEach, type AgentRow } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order"]) q[m] = () => q;
    q.maybeSingle = async () => (table === "remote_prospects_current" && st.dealErr ? { data: null, error: { message: "boom" } } : { data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: "Demo", amount: 5000 } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r(table === "company_agent_policies" && st.policyErr ? { data: null, error: { code: "XX000", message: "down" } } : { data: [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => (st.canSeeErr ? { data: null, error: { message: "rpc down" } } : { data: true, error: null }),
} as never;
const agent: AgentRow = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Close soon", trigger: { kind: "close_date_near", days: 7 }, actions: [{ kind: "notify", to: "rep" }] };
const claim = async () => {
  if (st.claimThrows) throw new Error("claim failed: claims down");
  return true;
};
beforeEach(() => {
  st.dealErr = false;
  st.canSeeErr = false;
  st.policyErr = false;
  st.claimThrows = false;
  st.inserts = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runAgent says when it failed before acting (cross-exam round 56)", () => {
  const cases: Array<[string, () => void, string]> = [
    ["the deal read failed", () => (st.dealErr = true), "Couldn't read the deal."],
    ["the who-it-acts-for check failed", () => (st.canSeeErr = true), "Couldn't check who the agent acts for."],
    ["the company's agent policy couldn't be read", () => (st.policyErr = true), ""],
    ["the claim was refused by the database", () => (st.claimThrows = true), "Couldn't claim this run, so it didn't act."],
  ];
  for (const [what, arrange, said] of cases) {
    it(`${what}: recorded, nothing acted, and flagged`, async () => {
      arrange();
      const r = await runAgent(admin, agent, "d1", false, { fireKey: "close:d1:2026-11-30:7", claim });
      expect(r.failedBeforeActing).toBe(true);
      expect(r.acted).toBe(false);
      if (said) expect(r.skipped).toBe(said);
      expect(st.inserts.filter((i) => i.table === "agent_runs")).toHaveLength(1);
    });
  }
  it("an approved run whose conditions are gone, with its claim refused, is flagged too", async () => {
    st.claimThrows = true;
    const gated: AgentRow = { ...agent, trigger: { kind: "close_date_near", days: 7, when: { min_amount: 1_000_000 } } as AgentRow["trigger"] };
    const r = await runAgent(admin, gated, "d1", false, { approves: 7, claim });
    expect(r.failedBeforeActing).toBe(true);
    expect(r.skipped).toBe("Couldn't claim this run, so it didn't act.");
  });
  it("a run that acts is not flagged", async () => {
    const r = await runAgent(admin, agent, "d1", false, { fireKey: "close:d1:2026-11-30:7", claim });
    expect(r.failedBeforeActing).toBeUndefined();
    expect(r.acted).toBe(true);
  });
});

describe("runEach keeps AI-field and playbook agents in order (cross-exam round 56)", () => {
  for (const kind of ["fields", "playbook"] as const) {
    it(`${kind}: the second starts after the first ends, while a plain agent runs alongside`, async () => {
      const log: string[] = [];
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => (release = r));
      const mk = (id: string, actions: AgentRow["actions"]): AgentRow => ({ ...agent, id, actions });
      const run = runEach("deal_stage", [mk("first", [{ kind }]), mk("second", [{ kind }]), mk("plain", [{ kind: "notify", to: "rep" }])], async (a) => {
        log.push(`start ${a.id}`);
        if (a.id === "first") await gate;
        log.push(`end ${a.id}`);
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(log).toContain("end plain");
      expect(log).not.toContain("start second");
      release();
      await run;
      expect(log.indexOf("start second")).toBeGreaterThan(log.indexOf("end first"));
    });
  }
});
