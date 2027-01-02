import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * "A call ends with an outcome" (0472; Gong C-ENG-04). Pinned:
 *   · the outcome list is Engage's dial outcomes and the recorded call's outcomes — this copy, flows.ts, outcomeLabels.ts
 *     and the migration's SQL list all agree, so one can't gain an outcome the others refuse;
 *   · TriggerZ takes 1-20 distinct known outcomes, keeps conditions, refuses an unknown or repeated one;
 *   · the runner fires only agents naming the outcome, once per fire key; a recorded call hidden from the agent's owner
 *     never fires it; a dial (no session) skips the hidden check;
 *   · a recorded call not on a deal fires nothing; one on a deal fires with the call-and-outcome key.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  link: { prospect_id: "d1" } as unknown,
  call: null as unknown,
  hidden: new Set<string>(),
  claimed: new Set<string>(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  failClaimOnce: false,
  failDayKeyOnce: false, // the next claim insert fails as a timeout would, storing none of its rows
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { fireCallOutcomeOnLink, fireRecordedCallOutcome, outcomeFireKey, runAgentsForCallOutcome } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order", "range"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 10 } : table === "remote_prospect_calls" ? st.link : table === "coaching_sessions" ? st.call : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "agents" ? st.agents : [], error: null });
    q.insert = (arg: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const rows = Array.isArray(arg) ? arg : [arg];
      for (const x of rows) st.inserts.push({ table, row: x });
      let e: { code?: string; message: string } | null = null;
      if (table === "agent_fires" && st.failDayKeyOnce && rows.some((x) => String(x.fire_key).startsWith("outcome:d:"))) {
        st.failDayKeyOnce = false;
        return Object.assign(Promise.resolve({ error: { code: "57014", message: "statement timeout" } }), { select: () => ({ single: async () => ({ data: null, error: null }) }) });
      }
      if (table === "agent_fires" && st.failClaimOnce) {
        st.failClaimOnce = false;
        return Object.assign(Promise.resolve({ error: { code: "57014", message: "statement timeout" } }), { select: () => ({ single: async () => ({ data: null, error: null }) }) });
      }
      if (table === "agent_fires") {
        // One insert is all or nothing, as Postgres (supervisor round 80): any key taken stores none of them.
        const ks = rows.map((x) => `${x.agent_id}|${x.fire_key}`);
        if (ks.some((k) => st.claimed.has(k)) || new Set(ks).size < ks.length) e = { code: "23505", message: "dupe" };
        else for (const k of ks) st.claimed.add(k);
      }
      return Object.assign(Promise.resolve({ error: e }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = (id: string, outcomes: string[]) => ({ id, company_id: "co1", owner_id: "mgr", name: id, trigger: { kind: "call_outcome", outcomes }, actions: [{ kind: "todo", title: "Send the recap" }] });
beforeEach(() => {
  st.agents = []; st.link = { prospect_id: "d1" }; st.call = null; st.hidden = new Set(); st.claimed = new Set(); st.inserts = []; st.failClaimOnce = false; st.failDayKeyOnce = false;
});
const runs = () => st.inserts.filter((i) => i.table === "agent_runs" && (i.row as { skipped?: string | null }).skipped == null);

describe("cross-exam 81: call-outcome claim", () => {
  it("retry after a failed insert acts exactly once; a third try acts nothing", async () => {
    st.agents = [agent("a1", ["meeting_booked"])];
    const e = { companyId: "co1", prospectId: "d1", outcome: "meeting_booked", fireKey: "outcome:a:1", at: Date.parse("2026-12-13T15:00:00Z") };
    st.failClaimOnce = true;
    await runAgentsForCallOutcome(admin, e);
    await runAgentsForCallOutcome(admin, e);
    await runAgentsForCallOutcome(admin, e);
    expect(runs()).toHaveLength(1);
  });
  it("a timeout on the insert carrying the day key loses nothing: the retry acts once (kills the two-insert mutant behaviourally)", async () => {
    st.agents = [agent("a1", ["meeting_booked"])];
    const e = { companyId: "co1", prospectId: "d1", outcome: "meeting_booked", fireKey: "outcome:a:1", at: Date.parse("2026-12-13T15:00:00Z") };
    st.failDayKeyOnce = true;
    await runAgentsForCallOutcome(admin, e);
    expect(runs()).toHaveLength(0);
    await runAgentsForCallOutcome(admin, e);
    expect(runs()).toHaveLength(1);
  });
  it("the call's own key is remembered even when the dial already took the day: moving the call to another deal never fires it again (agents.ts fireCallOutcomeOnLink promise)", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    st.call = { outcome: "follow_up", started_at: "2026-12-20T15:00:00Z", ended_at: "2026-12-20T15:20:00Z" };
    // 1. the Engage dial for this conversation acts on deal d1
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "follow_up", fireKey: outcomeFireKey({ activityId: "9" }), at: Date.parse("2026-12-20T15:20:30Z") });
    // 2. the recording's outcome is saved on d1: refused by the day key (correct)
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "follow_up" });
    expect(runs()).toHaveLength(1);
    // 3. the call is moved to deal d2: "a call moved to another deal never fires it a second time"
    st.link = { prospect_id: "d2" };
    await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    expect(runs()).toHaveLength(1);
  });
  it("control: recording first on d1, then moved to d2, acts once (own key stored)", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    st.call = { outcome: "follow_up", started_at: "2026-12-20T15:00:00Z", ended_at: "2026-12-20T15:20:00Z" };
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "follow_up" });
    st.link = { prospect_id: "d2" };
    await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    expect(runs()).toHaveLength(1);
  });
});
