import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-60 (2027-01-02): the "a deal turns at risk" agent trigger. Pinned: it fires on an open deal dealRisk judges at
 * risk today whose newest earlier snapshot held another level; never on a deal already at risk, one with no earlier
 * snapshot, one not at risk today, or a closed one; once per deal and earlier snapshot day; and only for its own kind.
 */
const st = vi.hoisted(() => ({ companies: [{ id: "co1", timezone: "UTC" }, { id: "co2", timezone: null }] as unknown[], doneCount: 0, claims: [] as unknown[], claimSet: new Set<string>(), stored: [] as unknown[], dupOnce: false, deals: {} as Record<string, unknown[] | null>, upserts: [] as unknown[][], runs: [] as unknown[], agents: [] as unknown[], ran: [] as unknown[], asked: [] as unknown[], people: [] as unknown[], stageList: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async (_db: unknown, _r: unknown, o: { companyId: string }) => (st.asked.push(o), o.companyId in st.deals ? st.deals[o.companyId] : [])) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, pid: string, test: boolean, on: { fireKey: string; claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { ok: true, skipped: "Already done", results: [], acted: false };
    st.ran.push({ agent: agent.id, pid, test, fireKey: on.fireKey });
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { atRiskFires, newestLevelPerDeal, runRevenueDaily } from "../daily";

const DAY = "2026-11-27";
const FAIL = { agents: false, prior: false };
const NOW = new Date("2026-11-27T12:00:00Z");
const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: "2026-12-01", closeDate: null, lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null, ...o });
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "range"]) q[m] = () => q;
    let cols = "";
    q.select = (c: string) => ((cols = c), q);
    q.range = (f: number) => (table === "deal_warning_snapshots" && FAIL.prior && cols.includes("level")) ? Promise.resolve({ data: null, error: { message: "snapshots down" } }) : (table === "agents" && FAIL.agents) ? Promise.resolve({ data: null, error: { message: "agents down" } }) : Promise.resolve({ data: f > 0 ? [] : table === "companies" ? st.companies : table === "agents" ? st.agents : table === "agent_fires" ? st.claims : table === "deal_warning_snapshots" ? st.stored : table === "profiles" ? st.people : [], error: null });
    // the "already recorded today?" count
    q.maybeSingle = async () => ({ data: table === "deal_stage_lists" ? st.stageList : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "profiles" ? st.people : null, count: table === "deal_warning_snapshots" ? st.doneCount : 0, error: null });
    q.insert = async (rows: unknown) => {
      if (table === "agent_fires") {
        const k = `${(rows as { agent_id: string }).agent_id}|${(rows as { fire_key: string }).fire_key}`;
        if (st.claimSet.has(k)) return { error: { code: "23505", message: "dup" } };
        st.claimSet.add(k);
        return { error: null };
      }
      if (st.dupOnce && Array.isArray(rows)) {
        st.dupOnce = false;
        return { error: { code: "23505", message: "dup" } };
      }
      st.upserts.push(Array.isArray(rows) ? rows : [rows]);
      return { error: null };
    };
    return q;
  },
} as never;
beforeEach(() => {
  FAIL.agents = false;
  FAIL.prior = false;
  st.deals = {};
  st.companies = [{ id: "co1", timezone: "UTC" }, { id: "co2", timezone: null }];
  st.doneCount = 0;
  st.claims = [];
  st.claimSet = new Set();
  st.stored = [];
  st.dupOnce = false;
  st.upserts = [];
  st.runs = [];
  st.agents = [];
  st.ran = [];
  st.asked = [];
  st.people = [];
  st.stageList = null;
});


const YDAY = "2026-11-26";
// Two serious warnings: no next call and a close date that passed.
const risky = (id: string, o: Record<string, unknown> = {}) => deal(id, { nextCallDate: null, closeDate: "2026-11-20", ...o });
const agent = { id: "ag", company_id: "co1", owner_id: "m", name: "At risk", trigger: { kind: "deal_at_risk" as const }, actions: [] };
const prior = (rows: Array<[string, string, string | null]>) => newestLevelPerDeal(rows.map(([prospect_id, day, level]) => ({ prospect_id, day, level })));

describe("cross-exam round 65: the at-risk decision is the snapshot's decision", () => {
  it("judges by the company's own day, as the snapshot it is compared with does (a Manila call on the booked day is on time)", async () => {
    st.companies = [{ id: "co1", timezone: "Asia/Manila" }];
    st.agents = [agent];
    // Booked for yesterday and called at 07:30 yesterday Manila time (23:30 UTC the day before): on time by the
    // company's day. With the passed close date that is one warning, "watch" — which is what last night's snapshot
    // (written with the company timezone) stored, and what tonight's snapshot will store again.
    const d = deal("m", { nextCallDate: YDAY, lastCallAt: "2026-11-25T23:30:00Z", closeDate: "2026-11-20" });
    st.deals = { co1: [d] };
    st.stored = [{ prospect_id: "m", day: YDAY, level: "watch", reasons: [] }];
    await runRevenueDaily(admin, NOW);
    expect(st.ran).toEqual([]);
  });
  it("asks only for the week before today (a deal back after a month away is not 'turned')", async () => {
    const asked: Array<[string, unknown[]]> = [];
    const spy = {
      from: (table: string) => {
        const q = (admin as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> }).from(table);
        let cols = "";
        const sel = q.select;
        q.select = (c: unknown) => ((cols = String(c)), sel!(c));
        for (const m of ["gte", "lt", "lte"]) {
          const orig = q[m];
          // only the at-risk read ("prospect_id, day, level"), not the gone-quiet-then-back one ("…, reasons")
          q[m] = (...a: unknown[]) => (table === "deal_warning_snapshots" && cols.includes("level") && asked.push([m, a]), orig!(...a));
        }
        return q;
      },
    } as never;
    st.companies = [{ id: "co1", timezone: "UTC" }];
    st.agents = [agent];
    st.deals = { co1: [risky("x")] };
    await runRevenueDaily(spy, NOW);
    expect(asked).toEqual(expect.arrayContaining([["gte", ["day", "2026-11-20"]], ["lt", ["day", DAY]]]));
  });
});

import { dealRisk } from "../../dealRisk";
import { AGENT_TEMPLATES } from "../../engage/agentTemplates";
describe("cross-exam round 65: 'two or more of its warnings'", () => {
  it("a deal the board lists with two warnings (Warnings (2)) is not at risk, so the words promise a run that never comes", () => {
    // Quiet past the limit, no amount, no open to-do: the Warnings tab (RemotePipeline) counts and lists all three.
    const d = deal("q", { amount: null, nextTodo: null, lastCallAt: "2026-11-01T00:00:00Z" });
    const r = dealRisk(d as never, DAY);
    expect(r.reasons.length).toBeGreaterThanOrEqual(2);
    expect(r.level).toBe("watch");
    expect(atRiskFires([agent], [d] as never, DAY, new Set(), prior([["q", YDAY, "ok"]]))).toEqual([]);
    const words = AGENT_TEMPLATES.find((t: { key: string }) => t.key === "turned_at_risk")!.why;
    // The template (and RemoteEngage's line, and agentDraft's) says "two or more of its warnings", unqualified.
    expect(words).not.toMatch(/two or more of its warnings\)/);
  });
});
