import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A #tag in a call comment runs its agents (0505; Gong gap C-CI-85 "#SupportTicket creates a ticket"). Pinned: only
 * agents watching one of the comment's tags run; only when the call is on a deal; once per agent, comment and tag; a call
 * hidden from the agent's owner never runs it; a failed read never throws (the comment is already saved).
 */
const st = vi.hoisted(() => ({ agents: [] as unknown[], claims: new Set<string>(), runs: [] as unknown[], keys: [] as string[], fail: false, linked: true, hidden: new Set<string>() }));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async (_a: unknown, ids: string[], owner: string) => new Set(st.hidden.has(owner) ? ids : [])) }));
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "order", "eq", "in", "range"]) q[m] = () => q;
    q.maybeSingle = async () => ({
      data: table === "remote_prospect_calls" ? (st.linked ? { prospect_id: "d1" } : null) : table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 100 } : null,
      error: null,
    });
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
import { commentTagFireKey, runAgentsForCommentTagged } from "../agents";

const agent = (id: string, trigger: Record<string, unknown>, owner = "mgr") => ({ id, company_id: "co1", owner_id: owner, name: "Ticket", trigger, actions: [{ kind: "webhook" }] });
const E = { companyId: "co1", sessionId: "s1", commentId: "c1", tags: ["supportticket", "pricing"] };
beforeEach(() => {
  st.agents = [];
  st.claims = new Set();
  st.runs = [];
  st.keys = [];
  st.fail = false;
  st.linked = true;
  st.hidden = new Set();
});

describe("runAgentsForCommentTagged (C-CI-85)", () => {
  it("runs the agents watching one of the comment's tags, once per comment and tag, with the call on the run", async () => {
    st.agents = [agent("a1", { kind: "comment_tagged", tag: "supportticket" }), agent("a2", { kind: "comment_tagged", tag: "legal" }), agent("a3", { kind: "deal_created" })];
    await runAgentsForCommentTagged(admin, E);
    expect(st.keys).toEqual([commentTagFireKey("c1", "supportticket")]);
    expect(st.runs).toEqual([expect.objectContaining({ agent_id: "a1", session_id: "s1", prospect_id: "d1" })]);
    await runAgentsForCommentTagged(admin, E);
    expect(st.runs.length).toBe(1);
    await runAgentsForCommentTagged(admin, { ...E, commentId: "c2" });
    expect(st.runs.length).toBe(2); // a new comment with the same tag runs again
  });
  it("nothing when the call is on no deal, the call is hidden from the owner, or there are no tags", async () => {
    st.agents = [agent("a1", { kind: "comment_tagged", tag: "supportticket" })];
    st.linked = false;
    await runAgentsForCommentTagged(admin, E);
    st.linked = true;
    st.hidden = new Set(["mgr"]);
    await runAgentsForCommentTagged(admin, E);
    st.hidden = new Set();
    await runAgentsForCommentTagged(admin, { ...E, tags: [] });
    expect(st.runs).toEqual([]);
  });
  it("a failed agents read never throws", async () => {
    st.fail = true;
    await expect(runAgentsForCommentTagged(admin, E)).resolves.toBeUndefined();
    expect(st.runs).toEqual([]);
  });
});
