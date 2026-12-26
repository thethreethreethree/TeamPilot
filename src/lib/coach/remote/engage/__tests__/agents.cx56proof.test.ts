import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * cx56 proofs for runEach (review round 54's concurrent event-trigger agents).
 *
 * P1 (kills surviving mutant A3): the shared in-flight brief must be keyed by the CALLS, not only the deal. Two agents
 * whose owners may hear different calls (a hidden call, 0337) must each get a brief over their own calls; keyed by the
 * deal alone, the second owner's agent is handed a brief written over a call hidden from them.
 *
 * P2 (finding F2): two agents of one trigger that both fill the AI fields. One after another (before the patch), the
 * second replayed the first's suggestion and, the AI answering the same, filed nothing ("The same read as the one already
 * standing is not filed again"). Side by side, both replay the history before either writes, so the same suggestion is
 * filed twice. FAILS on the patched code.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  briefCalls: [] as string[][],
  values: [] as Array<Record<string, unknown>>,
  valueInserts: 0,
  briefGate: null as Promise<void> | null,
  categories: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the test passes its own client"); } }));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
// Owner "boss" may hear both calls; owner "rep2" has s2 hidden from them.
vi.mock("../../hidePhrases", () => ({ hiddenFrom: async (_db: unknown, ids: string[], owner: string) => new Set(owner === "rep2" ? ids.filter((i) => i === "s2") : []) }));
vi.mock("../../revenue/dealCalls", () => ({
  loadDealCalls: async (_db: unknown, _id: string, o: { exclude?: (ids: string[]) => Promise<Set<string>> }) => {
    const all = [
      { sessionId: "s1", startedAt: "2026-12-20T10:00:00Z", version: 1, lines: [{ seq: 1, speaker: "Customer", text: "Our budget is 50k.", atMs: 1000 }] },
      { sessionId: "s2", startedAt: "2026-12-21T10:00:00Z", version: 1, lines: [{ seq: 1, speaker: "Customer", text: "Private.", atMs: 1000 }] },
    ];
    const hidden = o?.exclude ? await o.exclude(all.map((c) => c.sessionId)) : new Set<string>();
    return { linked: true, calls: all.filter((c) => !hidden.has(c.sessionId)) };
  },
}));
vi.mock("../../revenue/dealBriefRun", () => ({
  writeDealBrief: async (_db: unknown, a: { calls: Array<{ sessionId: string }> }) => {
    st.briefCalls.push(a.calls.map((c) => c.sessionId));
    if (st.briefGate) await st.briefGate;
    await new Promise((r) => setTimeout(r, 5));
    return { id: st.briefCalls.length, brief: {}, createdAt: "2026-12-26", stored: false };
  },
}));
vi.mock("@/lib/claude", () => ({
  aiFieldsCoach: async () => {
    await new Promise((r) => setTimeout(r, 5));
    return { suppressed: false, text: JSON.stringify({ fields: [{ n: 1, value: "50k", cites: [{ call: "C1", seq: 1 }] }] }) };
  },
}));
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "order", "in", "eq", "lt", "contains", "neq"]) q[m] = () => q;
    q.range = async (f: number) => ({ data: f > 0 ? [] : table === "agents" ? st.agents : table === "deal_ai_field_values" ? st.values.map((v) => ({ ...v })) : [], error: null });
    q.maybeSingle = async () => {
      if (table === "collateral_links") return { data: { id: "L1", company_id: "co1", prospect_id: "d1" }, error: null };
      if (table === "remote_prospect_calls") return { data: { prospect_id: "d1" }, error: null };
      if (table === "remote_prospects_current") return { data: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 100 }, error: null };
      if (table === "deal_ai_fields_current") return { data: { id: "set1", fields: [{ id: "budget", name: "Budget", question: "What is the budget?", type: "text" }] }, error: null };
      return { data: null, error: null };
    };
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = (rows: unknown) => {
      const p = (async () => {
        if (table === "remote_prospect_events") st.categories.push(String((rows as { value: { category: string } }).value.category));
        if (table === "deal_ai_field_values") {
          st.valueInserts += 1;
          for (const row of Array.isArray(rows) ? rows : [rows]) st.values.push({ ...(row as Record<string, unknown>), created_at: new Date().toISOString() });
        }
        return { error: null };
      })() as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ single: async () => ({ data: { id: "t1" }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
import {
  fireCollateralOpened, runAgentsForCallLinked, runAgentsForCallOutcome, runAgentsForCommentTagged, runAgentsForContactAdded,
  runAgentsForDealCreated, runAgentsForFieldChanged, runAgentsForStage, runAgentsForTrackers, type Trigger,
} from "../agents";

const E = { companyId: "co1", prospectId: "d1" };
const TRIGGERS: Array<{ name: string; trigger: Trigger; fire: () => Promise<void> }> = [
  { name: "deal_stage", trigger: { kind: "deal_stage", status: "won" }, fire: () => runAgentsForStage(admin, { ...E, status: "won", label: null, fireKey: "chg" }) },
  { name: "tracker_heard", trigger: { kind: "tracker_heard", tracker_id: "t1" }, fire: () => runAgentsForTrackers(admin, { companyId: "co1", sessionId: "s1", trackerIds: ["t1"] }) },
  { name: "call_linked", trigger: { kind: "call_linked" }, fire: () => runAgentsForCallLinked(admin, { ...E, sessionId: "s1", version: 1 }) },
  { name: "deal_created", trigger: { kind: "deal_created" }, fire: () => runAgentsForDealCreated(admin, E) },
  { name: "collateral_opened", trigger: { kind: "collateral_opened" }, fire: () => fireCollateralOpened(admin, "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9") },
  { name: "comment_tagged", trigger: { kind: "comment_tagged", tag: "risk" }, fire: () => runAgentsForCommentTagged(admin, { companyId: "co1", sessionId: "s1", commentId: "c1", tags: ["risk"] }) },
  { name: "contact_added", trigger: { kind: "contact_added" }, fire: () => runAgentsForContactAdded(admin, { ...E, contactId: "p1", role: "champion" }) },
  { name: "field_changed", trigger: { kind: "field_changed", field: "amount" }, fire: () => runAgentsForFieldChanged(admin, { ...E, field: "amount", fireKey: "chg" }) },
  { name: "call_outcome", trigger: { kind: "call_outcome", outcomes: ["booked"] }, fire: () => runAgentsForCallOutcome(admin, { ...E, outcome: "booked", fireKey: "o1", at: Date.parse("2026-12-26T12:00:00Z") }) },
];

const agent = (id: string, owner: string, actions: unknown[], trigger: Trigger = { kind: "deal_created" }) => ({ id, company_id: "co1", owner_id: owner, name: id, trigger, actions });
beforeEach(() => {
  st.agents = [];
  st.briefCalls = [];
  st.values = [];
  st.valueInserts = 0;
  st.briefGate = null;
  st.categories = [];
});

describe("cx56: one trigger's agents side by side", () => {
  it("P1: two brief agents whose owners hear different calls each get a brief over their own calls", async () => {
    st.agents = [agent("a1", "boss", [{ kind: "brief" }]), agent("a2", "rep2", [{ kind: "brief" }])];
    await runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" });
    expect(st.briefCalls.map((c) => c.join(",")).sort()).toEqual(["s1", "s1,s2"]);
  });

  // Kills surviving mutant A9 (a trigger that doesn't hand its agents the shared brief): pinned for every event trigger, not
  // only deal_created as the shipped test does.
  it.each(TRIGGERS)("P1b: $name: two agents briefing the same calls ask the AI once", async ({ trigger, fire }) => {
    st.agents = [agent("a1", "boss", [{ kind: "brief" }], trigger), agent("a2", "boss", [{ kind: "brief" }], trigger)];
    await fire();
    expect(st.briefCalls).toHaveLength(1);
  });

  // Kills surviving mutant A12 (the in-order category chain queued last): with more agents than places, the agents that
  // set the forecast category start in the first wave, not after every other agent has had a place.
  it("P1c: with more agents than places, the category agents don't wait for the others", async () => {
    let open!: () => void;
    st.briefGate = new Promise<void>((r) => (open = r));
    st.agents = [...Array.from({ length: 6 }, (_, i) => agent(`n${i}`, "boss", [{ kind: "brief" }])), agent("cat", "boss", [{ kind: "set_category", category: "commit", reason: "confirmed_timing" }])];
    const done = runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" });
    // Every brief waits; the category agent, made last, still acts in the first wave.
    await new Promise((r) => setTimeout(r, 30));
    expect(st.categories).toEqual(["commit"]);
    open();
    await done;
  });

  it("P2: two agents that fill the AI fields file one suggestion, as they did one after another", async () => {
    st.agents = [agent("a1", "boss", [{ kind: "fields" }]), agent("a2", "boss", [{ kind: "fields" }])];
    await runAgentsForDealCreated(admin, { companyId: "co1", prospectId: "d1" });
    expect(st.values.filter((v) => v.action === "ai_suggest")).toHaveLength(1);
  });
});
