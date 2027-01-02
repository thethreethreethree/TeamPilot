import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * One trigger's agents run side by side (review round 54): in a line, a slow agent (a brief is an AI call) held the
 * rest back, and inside after() under a route's maxDuration a later agent could be cut off after its claim and before its
 * run was saved, a fire lost without a trace. Pinned for every event trigger: a second agent starts while the first is
 * still acting; an agent that throws is logged and never stops the others; each agent still claims once and an already
 * taken claim still acts on nothing. Also: agents that set the forecast category keep their order, two agents briefing
 * the deal ask the AI once, and no more than AGENTS_AT_ONCE run at once.
 */
type Gate = { promise: Promise<void>; open: () => void };
const gate = (): Gate => {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
};
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  claims: new Set<string>(),
  keys: [] as string[],
  runs: [] as Array<Record<string, unknown>>,
  /** Every notification insert as it STARTS, by agent name (the notify action's payload carries it). */
  started: [] as string[],
  /** Agents whose notification insert waits until their gate opens. */
  gates: new Map<string, { promise: Promise<void> }>(),
  categories: [] as string[],
  briefCalls: 0,
  settingsReads: 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the test passes its own client"); } }));
vi.mock("@/lib/schedule/settings", () => ({
  getScheduleSettings: async () => {
    st.settingsReads += 1;
    return { timezone: "UTC" };
  },
}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: async () => new Set<string>() }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: async () => ({ calls: [{ sessionId: "s1", version: 1, lines: [] }] }) }));
vi.mock("../../revenue/dealBriefRun", () => ({
  writeDealBrief: async () => {
    st.briefCalls += 1;
    await new Promise((r) => setTimeout(r, 5));
    return { id: 77, brief: {}, createdAt: "2026-12-26", stored: false };
  },
}));
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "order", "in", "range", "eq", "lt", "contains", "neq"]) q[m] = () => q;
    q.maybeSingle = async () => {
      if (table === "collateral_links") return { data: { id: "L1", company_id: "co1", prospect_id: "d1" }, error: null };
      if (table === "remote_prospect_calls") return { data: { prospect_id: "d1" }, error: null };
      if (table === "remote_prospects_current") return { data: { id: "d1", name: "Acme", rep_id: "rep-1", status: "won", stage_label: null, amount: 100 }, error: null };
      return { data: null, error: null };
    };
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "agents" ? st.agents : [], error: null });
    q.insert = (arg: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const row = Array.isArray(arg) ? arg[0]! : arg;
      const res = (async () => {
        if (table === "agent_fires") {
          // One insert is all or nothing, as Postgres (supervisor round 80).
          const ks = (Array.isArray(arg) ? arg : [arg]).map((x) => `${x.agent_id}|${x.fire_key}`);
          st.keys.push(...ks);
          if (ks.some((k) => st.claims.has(k))) return { error: { code: "23505", message: "dup" } };
          for (const k of ks) st.claims.add(k);
          return { error: null };
        }
        if (table === "manager_notifications") {
          const name = String((row.payload as { agent_name: string }).agent_name);
          st.started.push(name);
          await st.gates.get(name)?.promise;
        }
        if (table === "remote_prospect_events") st.categories.push(String((row.value as { category: string }).category));
        if (table === "agent_runs") st.runs.push(row);
        return { error: null };
      })();
      const p = res as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ single: async () => ({ data: { id: "t1" }, error: null }), maybeSingle: async () => ({ data: { id: "t1" }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async (fn: string, args: Record<string, unknown>) => {
    if (fn === "rss_agent_can_see" && args.p_owner === "boom") throw new Error("connection reset");
    return { data: true, error: null };
  },
} as never;
import {
  AGENTS_AT_ONCE, fireCollateralOpened, runAgentsForCallLinked, runAgentsForCallOutcome, runAgentsForCommentTagged, runAgentsForContactAdded,
  runAgentsForDealCreated, runAgentsForFieldChanged, runAgentsForStage, runAgentsForTrackers, type Trigger,
} from "../agents";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
const E = { companyId: "co1", prospectId: "d1" };
/** Every event trigger: how to set it off, and the trigger an agent watching it carries. */
const TRIGGERS: Array<{ name: string; trigger: Trigger; fire: () => Promise<void>; claims: number }> = [
  { name: "deal_stage", trigger: { kind: "deal_stage", status: "won" }, fire: () => runAgentsForStage(admin, { ...E, status: "won", label: null, fireKey: "chg" }), claims: 1 },
  { name: "tracker_heard", trigger: { kind: "tracker_heard", tracker_id: "t1" }, fire: () => runAgentsForTrackers(admin, { companyId: "co1", sessionId: "s1", trackerIds: ["t1"] }), claims: 0 },
  { name: "call_linked", trigger: { kind: "call_linked" }, fire: () => runAgentsForCallLinked(admin, { ...E, sessionId: "s1", version: 1 }), claims: 1 },
  { name: "deal_created", trigger: { kind: "deal_created" }, fire: () => runAgentsForDealCreated(admin, E), claims: 1 },
  { name: "collateral_opened", trigger: { kind: "collateral_opened" }, fire: () => fireCollateralOpened(admin, TOKEN), claims: 1 },
  { name: "comment_tagged", trigger: { kind: "comment_tagged", tag: "risk" }, fire: () => runAgentsForCommentTagged(admin, { companyId: "co1", sessionId: "s1", commentId: "c1", tags: ["risk"] }), claims: 1 },
  { name: "contact_added", trigger: { kind: "contact_added" }, fire: () => runAgentsForContactAdded(admin, { ...E, contactId: "p1", role: "champion" }), claims: 1 },
  { name: "field_changed", trigger: { kind: "field_changed", field: "amount" }, fire: () => runAgentsForFieldChanged(admin, { ...E, field: "amount", fireKey: "chg" }), claims: 1 },
  { name: "call_outcome", trigger: { kind: "call_outcome", outcomes: ["booked"] }, fire: () => runAgentsForCallOutcome(admin, { ...E, outcome: "booked", fireKey: "o1", at: Date.parse("2026-12-26T12:00:00Z") }), claims: 2 },
];
const agent = (id: string, trigger: Trigger, actions: unknown[] = [{ kind: "notify", to: "owner" }], owner = "mgr") => ({ id, company_id: "co1", owner_id: owner, name: id, trigger, actions });
beforeEach(() => {
  st.agents = [];
  st.claims = new Set();
  st.keys = [];
  st.runs = [];
  st.started = [];
  st.gates = new Map();
  st.categories = [];
  st.briefCalls = 0;
  st.settingsReads = 0;
});

describe("one trigger's agents run side by side (review round 54)", () => {
  it.each(TRIGGERS)("$name: the second agent acts while the first is still acting", async ({ trigger, fire }) => {
    st.agents = [agent("a1", trigger), agent("a2", trigger)];
    const slow = gate();
    st.gates.set("a1", slow);
    const done = fire();
    // a2 starts, and finishes, while a1's action is still waiting: in a line it would wait for a1.
    await vi.waitFor(() => expect(st.runs.map((r) => r.agent_id)).toEqual(["a2"]));
    expect(st.started).toEqual(["a1", "a2"]);
    slow.open();
    await done;
    expect(st.runs.map((r) => r.agent_id).sort()).toEqual(["a1", "a2"]);
  });

  it.each(TRIGGERS)("$name: an agent that throws is logged and never stops the other; the trigger never throws", async ({ name, trigger, fire }) => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.agents = [agent("a1", trigger, undefined, "boom"), agent("a2", trigger)];
    await expect(fire()).resolves.toBeUndefined();
    expect(st.runs.map((r) => r.agent_id)).toEqual(["a2"]);
    expect(err.mock.calls.some((c) => String(c[0]).includes(`run failed trigger=${name} agent=a1`) && String(c[0]).includes("connection reset"))).toBe(true);
    err.mockRestore();
  });

  it.each(TRIGGERS.filter((t) => t.claims > 0))("$name: each agent claims once, and a claim already taken acts on nothing", async ({ trigger, fire, claims }) => {
    st.agents = [agent("a1", trigger), agent("a2", trigger)];
    await fire();
    expect(st.keys.filter((k) => k.startsWith("a1|"))).toHaveLength(claims);
    expect(st.keys.filter((k) => k.startsWith("a2|"))).toHaveLength(claims);
    expect(st.runs.map((r) => r.agent_id).sort()).toEqual(["a1", "a2"]);
    // The same event again: every claim is taken (23505), so neither agent acts or records a run.
    st.started = [];
    await fire();
    expect(st.started).toEqual([]);
    expect(st.runs).toHaveLength(2);
  });

  it("agents that set the forecast category keep the order they were made in, the last winning; the others don't wait for them", async () => {
    const t: Trigger = { kind: "deal_created" };
    st.agents = [
      agent("a1", t, [{ kind: "notify", to: "owner" }, { kind: "set_category", category: "commit", reason: "confirmed_timing" }]),
      agent("a2", t, [{ kind: "set_category", category: "best_case", reason: "slipped" }]),
      agent("a3", t),
    ];
    const slow = gate();
    st.gates.set("a1", slow);
    const done = runAgentsForDealCreated(admin, E);
    await vi.waitFor(() => expect(st.runs.map((r) => r.agent_id)).toEqual(["a3"]));
    // a2 sets a category too, so it waits for a1 rather than racing it.
    expect(st.categories).toEqual([]);
    slow.open();
    await done;
    expect(st.categories).toEqual(["commit", "best_case"]);
    expect(st.runs.map((r) => r.agent_id)).toEqual(["a3", "a1", "a2"]);
  });

  it("two agents that brief the deal ask the AI once; both point at the brief and the second says it already existed", async () => {
    const t: Trigger = { kind: "deal_created" };
    st.agents = [agent("a1", t, [{ kind: "brief" }]), agent("a2", t, [{ kind: "brief" }])];
    await runAgentsForDealCreated(admin, E);
    expect(st.briefCalls).toBe(1);
    const details = st.runs.flatMap((r) => (r.results as Array<{ ok: boolean; detail: string; ref?: string }>).slice(0, 1));
    expect(details).toHaveLength(2);
    expect(details.every((d) => d.ok && d.ref === "77")).toBe(true);
    expect(details.map((d) => d.detail).sort()).toEqual(["The brief for these calls already existed.", "Wrote the deal brief."]);
  });

  it("call-outcome agents running side by side read the company's day once, and each claims the same day key", async () => {
    const t: Trigger = { kind: "call_outcome", outcomes: ["booked"] };
    st.agents = [agent("a1", t), agent("a2", t), agent("a3", t)];
    await runAgentsForCallOutcome(admin, { ...E, outcome: "booked", fireKey: "o1", at: Date.parse("2026-12-26T12:00:00Z") });
    expect(st.settingsReads).toBe(1);
    expect(st.keys.filter((k) => k.endsWith("|outcome:d:d1:booked:2026-12-26"))).toHaveLength(3);
  });

  it(`no more than AGENTS_AT_ONCE (${AGENTS_AT_ONCE}) agents run at once; the rest start as places free up`, async () => {
    const t: Trigger = { kind: "deal_created" };
    const ids = Array.from({ length: AGENTS_AT_ONCE + 2 }, (_, i) => `a${i + 1}`);
    st.agents = ids.map((id) => agent(id, t));
    const gates = ids.map((id) => {
      const g = gate();
      st.gates.set(id, g);
      return g;
    });
    const done = runAgentsForDealCreated(admin, E);
    await vi.waitFor(() => expect(st.started).toHaveLength(AGENTS_AT_ONCE));
    await new Promise((r) => setTimeout(r, 10));
    expect(st.started).toHaveLength(AGENTS_AT_ONCE);
    gates[0]?.open();
    await vi.waitFor(() => expect(st.started).toHaveLength(AGENTS_AT_ONCE + 1));
    for (const g of gates) g.open();
    await done;
    expect(st.runs).toHaveLength(ids.length);
  });
});
