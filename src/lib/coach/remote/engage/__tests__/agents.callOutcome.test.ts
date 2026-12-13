import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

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
  hidden: new Set<string>(),
  claimed: new Set<string>(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { fireRecordedCallOutcome, outcomeFireKey, outcomeTriggerMatches, runAgentsForCallOutcome } from "../agents";
import { CALL_OUTCOME_KEYS, TriggerZ, callOutcomeWord } from "../agentSchema";
import { DEFAULT_OUTCOMES } from "../flows";
import { OUTCOME_ORDER } from "../../../v5/outcomeLabels";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 10 } : table === "remote_prospect_calls" ? st.link : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "agents" ? st.agents : [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      let e: { code?: string; message: string } | null = null;
      if (table === "agent_fires") {
        const k = `${row.agent_id}|${row.fire_key}`;
        if (st.claimed.has(k)) e = { code: "23505", message: "dupe" };
        st.claimed.add(k);
      }
      return Object.assign(Promise.resolve({ error: e }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = (id: string, outcomes: string[]) => ({ id, company_id: "co1", owner_id: "mgr", name: id, trigger: { kind: "call_outcome", outcomes }, actions: [{ kind: "todo", title: "Send the recap" }] });
const fires = () => st.inserts.filter((i) => i.table === "agent_fires");

beforeEach(() => {
  st.agents = [];
  st.link = { prospect_id: "d1" };
  st.hidden = new Set();
  st.claimed = new Set();
  st.inserts = [];
});

describe("the outcome list", () => {
  it("is Engage's dial outcomes and the recorded call's, once each", () => {
    expect(new Set(CALL_OUTCOME_KEYS)).toEqual(new Set([...DEFAULT_OUTCOMES.map((o) => o.key), ...OUTCOME_ORDER]));
    expect(new Set(CALL_OUTCOME_KEYS).size).toBe(CALL_OUTCOME_KEYS.length);
  });
  it("matches the migration's SQL list", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../../../../../supabase/migrations/0472_agent_call_outcome.sql"), "utf8");
    const list = sql.slice(sql.indexOf("not in ('no_voicemail'"));
    const keys = list.slice(list.indexOf("(") + 1, list.indexOf("))")).match(/'([a-z_]+)'/g)!.map((k) => k.slice(1, -1));
    expect(new Set(keys)).toEqual(new Set(CALL_OUTCOME_KEYS));
  });
  it("has words for each: Engage's label first, the recorded call's otherwise", () => {
    expect(callOutcomeWord("meeting_booked")).toBe("Meeting booked");
    expect(callOutcomeWord("follow_up")).toBe("Follow up");
    expect(callOutcomeWord("sold")).toBe("Sold");
    expect(callOutcomeWord("no_contact")).toBe("No contact");
  });
});

describe("TriggerZ call_outcome", () => {
  const parse = (t: unknown) => TriggerZ.safeParse(t).success;
  it("takes known outcomes, with conditions kept", () => {
    expect(parse({ kind: "call_outcome", outcomes: ["meeting_booked", "sold"] })).toBe(true);
    const r = TriggerZ.parse({ kind: "call_outcome", outcomes: ["referral"], when: { min_amount: 5 } });
    expect(r).toEqual({ kind: "call_outcome", outcomes: ["referral"], when: { min_amount: 5 } });
  });
  it.each([
    [{ kind: "call_outcome", outcomes: [] }, "none"],
    [{ kind: "call_outcome", outcomes: ["sold", "sold"] }, "repeated"],
    [{ kind: "call_outcome", outcomes: ["won"] }, "unknown"],
    [{ kind: "call_outcome", outcomes: "sold" }, "not a list"],
    [{ kind: "call_outcome" }, "missing"],
  ] as Array<[unknown, string]>)("refuses %j (%s)", (t) => expect(parse(t)).toBe(false));
});

describe("the runner", () => {
  it("outcomeTriggerMatches: only a call_outcome trigger naming the outcome", () => {
    expect(outcomeTriggerMatches({ kind: "call_outcome", outcomes: ["busy", "sold"] }, "sold")).toBe(true);
    expect(outcomeTriggerMatches({ kind: "call_outcome", outcomes: ["busy"] }, "sold")).toBe(false);
    expect(outcomeTriggerMatches({ kind: "call_linked" }, "sold")).toBe(false);
  });
  it("fire keys: a dial by its activity; a recorded call by call and outcome", () => {
    expect(outcomeFireKey({ activityId: "77" })).toBe("outcome:a:77");
    expect(outcomeFireKey({ sessionId: "s1", outcome: "sold" })).toBe("outcome:s:s1:sold");
  });
  it("runs only the agents naming the outcome, once per fire key", async () => {
    st.agents = [agent("a1", ["meeting_booked"]), agent("a2", ["busy"]), { ...agent("a3", []), trigger: { kind: "call_linked" } }];
    const e = { companyId: "co1", prospectId: "d1", outcome: "meeting_booked", fireKey: "outcome:a:1" };
    await runAgentsForCallOutcome(admin, e);
    await runAgentsForCallOutcome(admin, e);
    expect(fires().map((f) => [f.row.agent_id, f.row.fire_key])).toEqual([["a1", "outcome:a:1"], ["a1", "outcome:a:1"]]);
    const runs = st.inserts.filter((i) => i.table === "agent_runs");
    expect(runs).toHaveLength(1);
    expect(runs[0]?.row).toMatchObject({ agent_id: "a1", fire_key: "outcome:a:1", session_id: null });

  });
  it("a recorded call hidden from the agent's owner never fires it", async () => {
    st.agents = [agent("a1", ["sold"])];
    st.hidden = new Set(["s1"]);
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "sold", sessionId: "s1", fireKey: "outcome:s:s1:sold" });
    expect(st.inserts).toEqual([]);
  });
  it("a recorded call on a deal fires with the call-and-outcome key; a different outcome fires again", async () => {
    st.agents = [agent("a1", ["sold", "no_sale"])];
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "sold" });
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "sold" });
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "no_sale" });
    const runs = st.inserts.filter((i) => i.table === "agent_runs");
    expect(runs.map((r) => r.row.fire_key)).toEqual(["outcome:s:s1:sold", "outcome:s:s1:no_sale"]);
    expect(runs[0]?.row).toMatchObject({ session_id: "s1" });
  });
  it("a recorded call not on a deal fires nothing", async () => {
    st.agents = [agent("a1", ["sold"])];
    st.link = null;
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "sold" });
    expect(st.inserts).toEqual([]);
  });
});
