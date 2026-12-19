import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Agent depth (0469; Gong C-AI-18/19/20). Pinned:
 *   · unmetCondition — both sides of each term (min_amount: none / under / at; reps: in / out; no conditions).
 *   · runAgent checks conditions after "can see" and BEFORE the once-only claim: a real run that misses them takes no
 *     claim, records nothing and acts on nothing; a test run records why.
 *   · set_category writes one forecast_category event by the agent's owner; a deal already in it is left as it is; a
 *     failed read writes nothing.
 *   · contactTriggerMatches / fieldChanged — both sides; runAgentsForContactAdded claims once per agent, deal and contact.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 8000 as number | string | null } as Record<string, unknown>,
  lastCategory: null as unknown,
  failOn: "" as string,
  agents: [] as unknown[],
  claimed: new Set<string>(),
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
import { contactTriggerMatches, fieldChanged, fieldTriggerMatches, runAgent, runAgentsForContactAdded, unmetCondition } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order", "range"]) q[m] = () => q;
    const err = st.failOn === table ? { message: "boom" } : null;
    q.maybeSingle = async () => ({ data: err ? null : table === "remote_prospects_current" ? st.deal : table === "remote_prospect_events" ? (st.lastCategory ? { value: st.lastCategory } : null) : null, error: err });
    q.then = (r: (v: unknown) => unknown) => r({ data: err ? null : table === "agents" ? st.agents : [], error: err });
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
const setCat = { kind: "set_category" as const, category: "commit" as const, reason: "budget_approved" as const };
const agent = (when?: { min_amount?: number; reps?: string[] }) => ({ id: "a1", company_id: "co1", owner_id: "mgr", name: "Big deals to commit", trigger: { kind: "call_linked" as const, ...(when ? { when } : {}) }, actions: [setCat] });
const tables = () => st.inserts.map((i) => i.table);
beforeEach(() => {
  st.deal = { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 8000 };
  st.lastCategory = null;
  st.failOn = "";
  st.agents = [];
  st.claimed = new Set();
  st.inserts = [];
});

describe("unmetCondition", () => {
  it("no conditions: met", () => expect(unmetCondition(undefined, { amount: null, rep_id: "r" })).toBeNull());
  it("min_amount: at or over is met; under, or no amount, is not", () => {
    expect(unmetCondition({ min_amount: 5000 }, { amount: 5000, rep_id: "r" })).toBeNull();
    expect(unmetCondition({ min_amount: 5000 }, { amount: 4999, rep_id: "r" })).toMatch(/under 5000/);
    expect(unmetCondition({ min_amount: 0 }, { amount: null, rep_id: "r" })).toMatch(/no amount/);
  });
  it("reps: the deal's rep on the list is met; off it is not", () => {
    expect(unmetCondition({ reps: ["r", "s"] }, { amount: null, rep_id: "s" })).toBeNull();
    expect(unmetCondition({ reps: ["r"] }, { amount: null, rep_id: "x" })).toMatch(/rep/);
  });
  it("0506 stages: the deal at a named stage (case and spaces ignored) is met; another stage, or none, is not", () => {
    expect(unmetCondition({ stages: ["Proposal", "Demo"] }, { amount: null, rep_id: "r", stage_label: "  proposal " })).toBeNull();
    expect(unmetCondition({ stages: ["Proposal"] }, { amount: null, rep_id: "r", stage_label: "Demo" })).toBe("the deal is at Demo, not Proposal");
    expect(unmetCondition({ stages: ["Proposal"] }, { amount: null, rep_id: "r", stage_label: null })).toMatch(/no stage/);
    expect(unmetCondition({ stages: ["Proposal"], min_amount: 10 }, { amount: 5, rep_id: "r", stage_label: "Proposal" })).toMatch(/under/);
  });
  it("both: each must hold", () => {
    expect(unmetCondition({ min_amount: 10, reps: ["r"] }, { amount: 20, rep_id: "x" })).toMatch(/rep/);
    expect(unmetCondition({ min_amount: 10, reps: ["r"] }, { amount: 5, rep_id: "r" })).toMatch(/under/);
    expect(unmetCondition({ min_amount: 10, reps: ["r"] }, { amount: 20, rep_id: "r" })).toBeNull();
  });
  it("0552 match all: the same as no match — the first miss is said", () => {
    expect(unmetCondition({ min_amount: 10, reps: ["r"], match: "all" }, { amount: 5, rep_id: "x" })).toMatch(/under 10/);
    expect(unmetCondition({ min_amount: 10, reps: ["r"], match: "all" }, { amount: 20, rep_id: "r" })).toBeNull();
  });
  it("0552 match any: one condition met is enough; none met says every miss", () => {
    expect(unmetCondition({ min_amount: 10, reps: ["r"], match: "any" }, { amount: 5, rep_id: "r" })).toBeNull();
    expect(unmetCondition({ min_amount: 10, reps: ["r"], match: "any" }, { amount: 20, rep_id: "x" })).toBeNull();
    expect(unmetCondition({ stages: ["Demo"], reps: ["r"], match: "any" }, { amount: null, rep_id: "x", stage_label: "Demo" })).toBeNull();
    const why = unmetCondition({ min_amount: 10, reps: ["r"], stages: ["Demo"], match: "any" }, { amount: 5, rep_id: "x", stage_label: "Won" });
    expect(why).toMatch(/^none of its conditions holds: /);
    expect(why).toMatch(/under 10/);
    expect(why).toMatch(/rep/);
    expect(why).toMatch(/at Won, not Demo/);
  });
});

describe("runAgent with conditions", () => {
  it("a real run that misses them takes no claim, records nothing and acts on nothing", async () => {
    const claim = vi.fn(async () => true);
    const r = await runAgent(admin, agent({ min_amount: 10000 }), "d1", false, { claim } as never);
    expect(claim).not.toHaveBeenCalled();
    expect(st.inserts).toEqual([]);
    expect(r.acted).toBe(false);
    expect(r.skipped).toMatch(/^Conditions not met: the deal's amount is under 10000/);
  });
  it("a test run that misses them records why", async () => {
    st.deal = { ...st.deal, amount: null };
    const r = await runAgent(admin, agent({ min_amount: 1 }), "d1", true);
    expect(tables()).toEqual(["agent_runs"]);
    expect(r.skipped).toMatch(/no amount/);
  });
  it("an amount read as text (numeric) still compares as a number", async () => {
    st.deal = { ...st.deal, amount: "12000" };
    const r = await runAgent(admin, agent({ min_amount: 10000 }), "d1", false);
    expect(r.skipped ?? null).toBeNull();
    expect(st.inserts.some((i) => i.table === "remote_prospect_events")).toBe(true);
  });
  it("met: it acts", async () => {
    const r = await runAgent(admin, agent({ reps: ["rep-1"] }), "d1", false);
    expect(r.results[0]).toEqual({ kind: "set_category", ok: true, detail: "Put the deal in Commit (budget approved)." });
  });
});

describe("set_category", () => {
  it("writes one forecast_category event by the agent's owner, with the reason", async () => {
    await runAgent(admin, agent(), "d1", false);
    expect(st.inserts.filter((i) => i.table === "remote_prospect_events")).toEqual([{ table: "remote_prospect_events", row: { prospect_id: "d1", company_id: "co1", kind: "forecast_category", value: { category: "commit", reason: "budget_approved" }, actor_id: "mgr" } }]);
  });
  it("a deal already in that category is left as it is; another category is changed", async () => {
    st.lastCategory = { category: "commit", reason: "other" };
    const r = await runAgent(admin, agent(), "d1", false);
    expect(st.inserts.some((i) => i.table === "remote_prospect_events")).toBe(false);
    expect(r.results[0]!.detail).toBe("The deal was already in Commit.");
    st.lastCategory = { category: "pipeline", reason: "other" };
    await runAgent(admin, agent(), "d1", false);
    expect(st.inserts.some((i) => i.table === "remote_prospect_events")).toBe(true);
  });
  it("a test run writes no event", async () => {
    const r = await runAgent(admin, agent(), "d1", true);
    expect(st.inserts.some((i) => i.table === "remote_prospect_events")).toBe(false);
    expect(r.results[0]!.detail).toBe("Would put the deal in Commit (budget approved).");
  });
});

describe("contact and field triggers", () => {
  it("contactTriggerMatches: any role, one role, never a removal, never another kind", () => {
    expect(contactTriggerMatches({ kind: "contact_added" }, "user")).toBe(true);
    expect(contactTriggerMatches({ kind: "contact_added", role: "champion" }, "champion")).toBe(true);
    expect(contactTriggerMatches({ kind: "contact_added", role: "champion" }, "user")).toBe(false);
    expect(contactTriggerMatches({ kind: "contact_added" }, "removed")).toBe(false);
    expect(contactTriggerMatches({ kind: "call_linked" }, "user")).toBe(false);
  });
  it("fieldChanged: a different or first value counts; the same value (numeric text or a timestamp's day) doesn't", () => {
    expect(fieldChanged("amount", null, 5)).toBe(true);
    expect(fieldChanged("amount", "5000", 5000)).toBe(false);
    expect(fieldChanged("amount", "5000", 6000)).toBe(true);
    expect(fieldChanged("close_date", "2026-12-31", "2026-12-31")).toBe(false);
    expect(fieldChanged("close_date", "2026-12-31", "2027-01-15")).toBe(true);
    expect(fieldChanged("close_date", "2026-12-31", null)).toBe(true);
  });
  it("runAgentsForContactAdded runs a matching agent once per deal and contact", async () => {
    st.agents = [{ ...agent(), trigger: { kind: "contact_added", role: "champion" } }, { ...agent(), id: "a2", trigger: { kind: "call_linked" } }];
    await runAgentsForContactAdded(admin, { companyId: "co1", prospectId: "d1", contactId: "c1", role: "champion" });
    await runAgentsForContactAdded(admin, { companyId: "co1", prospectId: "d1", contactId: "c1", role: "champion" });
    const fires = st.inserts.filter((i) => i.table === "agent_fires");
    expect(fires.map((f) => f.row.agent_id)).toEqual(["a1", "a1"]);
    expect(st.inserts.filter((i) => i.table === "remote_prospect_events")).toHaveLength(1);
    await runAgentsForContactAdded(admin, { companyId: "co1", prospectId: "d1", contactId: "c2", role: "user" });
    expect(st.inserts.filter((i) => i.table === "agent_fires")).toHaveLength(2);
  });
});

describe("0550: a company field trigger", () => {
  it("fieldTriggerMatches: the same field, and for a company field the same id", () => {
    expect(fieldTriggerMatches({ kind: "field_changed", field: "amount" }, { field: "amount" })).toBe(true);
    expect(fieldTriggerMatches({ kind: "field_changed", field: "amount" }, { field: "close_date" })).toBe(false);
    expect(fieldTriggerMatches({ kind: "field_changed", field: "custom", field_id: "budget" }, { field: "custom", fieldId: "budget" })).toBe(true);
    expect(fieldTriggerMatches({ kind: "field_changed", field: "custom", field_id: "budget" }, { field: "custom", fieldId: "timeline" })).toBe(false);
    expect(fieldTriggerMatches({ kind: "field_changed", field: "custom" }, { field: "custom", fieldId: "budget" })).toBe(false);
    expect(fieldTriggerMatches({ kind: "field_changed", field: "amount" }, { field: "custom", fieldId: "amount" })).toBe(false);
    expect(fieldTriggerMatches({ kind: "deal_created" }, { field: "amount" })).toBe(false);
  });
});
