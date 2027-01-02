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
  call: null as unknown,
  hidden: new Set<string>(),
  claimed: new Set<string>(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  failClaimOnce: false, // the next claim insert fails as a timeout would, storing none of its rows
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { fireCallOutcomeOnLink, fireRecordedCallOutcome, localDay, outcomeDayKey, outcomeFireKey, outcomeTriggerMatches, runAgentsForCallOutcome } from "../agents";
import { CALL_OUTCOME_KEYS, TriggerZ, callOutcomeWord } from "../agentSchema";
import { DEFAULT_OUTCOMES } from "../flows";
import { OUTCOME_ORDER } from "../../../v5/outcomeLabels";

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
const fires = () => st.inserts.filter((i) => i.table === "agent_fires");

beforeEach(() => {
  st.agents = [];
  st.link = { prospect_id: "d1" };
  st.call = null;
  st.hidden = new Set();
  st.claimed = new Set();
  st.inserts = [];
  st.failClaimOnce = false;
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
  it("a claim that fails for a moment stores neither key, so the retry acts (supervisor round 80)", async () => {
    st.agents = [agent("a1", ["meeting_booked"])];
    const e = { companyId: "co1", prospectId: "d1", outcome: "meeting_booked", fireKey: "outcome:a:1" };
    st.failClaimOnce = true;
    await runAgentsForCallOutcome(admin, e);
    expect(st.claimed.size).toBe(0);
    expect(st.inserts.filter((i) => i.table === "agent_runs" && (i.row as { skipped?: string | null }).skipped == null)).toEqual([]);
    await runAgentsForCallOutcome(admin, e);
    expect(st.claimed.size).toBe(2);
    const runs = st.inserts.filter((i) => i.table === "agent_runs").map((i) => i.row as { fire_key?: string; skipped?: string | null });
    expect(runs.at(-1)).toMatchObject({ fire_key: "outcome:a:1", skipped: null });
    // Both keys, one insert: stored together.
    expect([...st.claimed].map((k) => k.split("|")[1]!.split(":").slice(0, 2).join(":")).sort()).toEqual(["outcome:a", "outcome:d"]);
  });
  it("runs only the agents naming the outcome, once per fire key", async () => {
    st.agents = [agent("a1", ["meeting_booked"]), agent("a2", ["busy"]), { ...agent("a3", []), trigger: { kind: "call_linked" } }];
    const e = { companyId: "co1", prospectId: "d1", outcome: "meeting_booked", fireKey: "outcome:a:1" };
    await runAgentsForCallOutcome(admin, e);
    await runAgentsForCallOutcome(admin, e);
    // Both keys in one insert each time (supervisor round 80); the second insert is refused whole, and then this
    // source's own key is offered alone (round 81), already taken here.
    expect(fires().map((f) => [f.row.agent_id, String(f.row.fire_key).replace(/\d{4}-\d{2}-\d{2}$/, "DAY")])).toEqual([["a1", "outcome:a:1"], ["a1", "outcome:d:d1:meeting_booked:DAY"], ["a1", "outcome:a:1"], ["a1", "outcome:d:d1:meeting_booked:DAY"], ["a1", "outcome:a:1"]]);
    expect(st.claimed.size).toBe(2);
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

describe("one conversation logged twice (residual call-outcome-double-fire)", () => {
  const runs = () => st.inserts.filter((i) => i.table === "agent_runs");
  const AT = Date.parse("2026-12-13T15:00:00Z");
  it("a dial and the recording of the same call, same deal and outcome, act once", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "follow_up", fireKey: outcomeFireKey({ activityId: "9" }), at: AT });
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "follow_up", sessionId: "s1", fireKey: outcomeFireKey({ sessionId: "s1", outcome: "follow_up" }), at: AT + 600_000 });
    expect(runs()).toHaveLength(1);
    // Both tried the same deal-outcome-day key; the recording's try was refused, so nothing was done for it.
    expect(new Set(fires().filter((f) => String(f.row.fire_key).startsWith("outcome:d:")).map((f) => f.row.fire_key)).size).toBe(1);
    expect(fires().filter((f) => String(f.row.fire_key).startsWith("outcome:d:"))).toHaveLength(2);
  });
  it("another day, another deal or another outcome still acts", async () => {
    st.agents = [agent("a1", ["follow_up", "sold"])];
    const go = (prospectId: string, outcome: string, id: string, at: number) => runAgentsForCallOutcome(admin, { companyId: "co1", prospectId, outcome, fireKey: outcomeFireKey({ activityId: id }), at });
    await go("d1", "follow_up", "1", AT);
    await go("d1", "follow_up", "2", AT + 86_400_000);
    await go("d2", "follow_up", "3", AT);
    await go("d1", "sold", "4", AT);
    expect(runs()).toHaveLength(4);
  });
  it("the day is the company's local day", () => {
    expect(localDay(Date.parse("2026-12-14T02:00:00Z"), "America/New_York")).toBe("2026-12-13");
    expect(localDay(Date.parse("2026-12-14T02:00:00Z"), "UTC")).toBe("2026-12-14");
    expect(localDay(Date.parse("2026-12-14T02:00:00Z"), "Not/AZone")).toBe("2026-12-14");
    expect(outcomeDayKey("d1", "sold", "2026-12-13")).toBe("outcome:d:d1:sold:2026-12-13");
  });
});

describe("the recording's day is the call's day (review 2026-12-13)", () => {
  it("a call that ends after midnight has the day it ended on, as its Engage dial does", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    st.call = { started_at: "2026-01-05T23:58:00Z", ended_at: "2026-01-06T00:05:00Z" };
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "follow_up", fireKey: outcomeFireKey({ activityId: "8" }), at: Date.parse("2026-01-06T00:05:30Z") });
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "follow_up" });
    expect(st.inserts.filter((i) => i.table === "agent_runs")).toHaveLength(1);
  });
  it("an outcome saved today on a call from January acts once with that day's dial", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    st.call = { started_at: "2026-01-05T15:00:00Z" };
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "follow_up", fireKey: outcomeFireKey({ activityId: "7" }), at: Date.parse("2026-01-05T15:20:00Z") });
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "follow_up" });
    expect(st.inserts.filter((i) => i.table === "agent_runs")).toHaveLength(1);
  });
});

// Gong builder 4: an outcome saved before the call was put on a deal runs the outcome agents when it is linked.
describe("a call linked to a deal after its outcome was saved", () => {
  it("allowed: runs the agents for the outcome it has, with the same key a saved outcome uses, so a later save never fires twice", async () => {
    st.agents = [agent("a1", ["follow_up"])];
    st.call = { outcome: "follow_up", started_at: "2026-12-20T15:00:00Z", ended_at: "2026-12-20T15:20:00Z" };
    await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    // The link itself ran it, with the call's own outcome.
    expect(st.inserts.filter((i) => i.table === "agent_runs").map((r) => r.row.fire_key)).toEqual(["outcome:s:s1:follow_up"]);
    await fireRecordedCallOutcome(admin, { companyId: "co1", sessionId: "s1", outcome: "follow_up" });
    await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    const runs = st.inserts.filter((i) => i.table === "agent_runs");
    expect(runs.map((r) => r.row.fire_key)).toEqual(["outcome:s:s1:follow_up"]);
    expect(runs[0]?.row).toMatchObject({ agent_id: "a1", session_id: "s1" });
  });
  it("refused: no outcome, an outcome no trigger can name, or a call hidden from the owner runs nothing", async () => {
    // The agent row names "won" too (a stored row the schema would refuse), so only the outcome check stops it.
    st.agents = [agent("a1", ["sold", "won"])];
    for (const call of [{ outcome: null }, null, { outcome: "won" }]) {
      st.call = call;
      await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    }
    expect(st.inserts).toEqual([]);
    st.call = { outcome: "sold" };
    st.hidden = new Set(["s1"]);
    await fireCallOutcomeOnLink(admin, { companyId: "co1", sessionId: "s1" });
    expect(st.inserts).toEqual([]);
  });
});

