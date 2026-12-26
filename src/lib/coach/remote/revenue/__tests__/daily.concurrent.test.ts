import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 55: the nightly date agents ran one deal after another inside the cron, so one slow agent (a deal brief)
 * held up every deal after it until the run's time was gone. Deals now run side by side, at most DEALS_AT_ONCE; one deal's
 * fires keep their order; a run that throws is logged, the others still run, and the company still fails so a later slot
 * retries it.
 */
type Deferred = { promise: Promise<void>; resolve: () => void };
const defer = (): Deferred => {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  deals: [] as unknown[],
  claimSet: new Set<string>(),
  claimFail: new Set<string>(),
  log: [] as string[],
  hold: new Map<string, { promise: Promise<void> }>(),
  inFlight: 0,
  maxInFlight: 0,
  upserts: [] as unknown[][],
}));
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({ listProspects: vi.fn(async () => st.deals) }));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, pid: string, _t: boolean, on: { claim: () => Promise<boolean> }) => {
    if (!(await on.claim())) return { ok: true, skipped: "Already done", results: [], acted: false };
    st.inFlight += 1;
    st.maxInFlight = Math.max(st.maxInFlight, st.inFlight);
    st.log.push(`start ${agent.id}@${pid}`);
    await st.hold.get(`${agent.id}@${pid}`)?.promise;
    st.log.push(`end ${agent.id}@${pid}`);
    st.inFlight -= 1;
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { DEALS_AT_ONCE, runRevenueDaily } from "../daily";

const NOW = new Date("2026-11-27T12:00:00Z");
const deal = (id: string) => ({ id, repId: "r1", name: id, status: "open", amount: 100, nextCallDate: "2026-12-01", closeDate: "2026-11-30", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null });
const agent = (id: string) => ({ id, company_id: "co1", owner_id: "m", name: id, trigger: { kind: "close_date_near", days: 7 }, actions: [] });
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "range"]) q[m] = () => q;
    q.range = (f: number) => Promise.resolve({ data: f > 0 ? [] : table === "companies" ? [{ id: "co1", timezone: "UTC" }] : table === "agents" ? st.agents : [], error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: null, count: 0, error: null });
    q.insert = async (rows: unknown) => {
      if (table === "agent_fires") {
        const row = rows as { agent_id: string; fire_key: string };
        if (st.claimFail.has(row.agent_id)) return { error: { code: "XX000", message: "claims down" } };
        const k = `${row.agent_id}|${row.fire_key}`;
        if (st.claimSet.has(k)) return { error: { code: "23505", message: "dup" } };
        st.claimSet.add(k);
        return { error: null };
      }
      st.upserts.push(Array.isArray(rows) ? rows : [rows]);
      return { error: null };
    };
    return q;
  },
} as never;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => {
  st.agents = [];
  st.deals = [];
  st.claimSet = new Set();
  st.claimFail = new Set();
  st.log = [];
  st.hold = new Map();
  st.inFlight = 0;
  st.maxInFlight = 0;
  st.upserts = [];
});

describe("nightly date agents run deals side by side (review round 55)", () => {
  it("a deal whose agent is still running doesn't hold up the next deal", async () => {
    st.agents = [agent("ag")];
    st.deals = [deal("a"), deal("b")];
    const slow = defer();
    st.hold.set("ag@a", slow);
    const run = runRevenueDaily(admin, NOW);
    await flush();
    await new Promise((r) => setTimeout(r, 20));
    expect(st.log).toContain("end ag@b");
    expect(st.log).not.toContain("end ag@a");
    slow.resolve();
    const r = await run;
    expect(r.fired).toBe(2);
    expect(r.failedCompanies).toBe(0);
  });

  it("one deal's agents keep their order: the second starts after the first ends", async () => {
    st.agents = [agent("first"), agent("second")];
    st.deals = [deal("a")];
    const slow = defer();
    st.hold.set("first@a", slow);
    const run = runRevenueDaily(admin, NOW);
    await new Promise((r) => setTimeout(r, 20));
    expect(st.log).toEqual(["start first@a"]);
    slow.resolve();
    await run;
    expect(st.log).toEqual(["start first@a", "end first@a", "start second@a", "end second@a"]);
  });

  it("a refused claim is logged with the agent and deal, the other deals still run, and the company fails so it is retried", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.agents = [agent("bad"), agent("good")];
    st.deals = [deal("a"), deal("b")];
    st.claimFail.add("bad");
    const r = await runRevenueDaily(admin, NOW);
    expect(st.log.filter((l) => l.startsWith("end good"))).toEqual(["end good@a", "end good@b"]);
    expect(r).toMatchObject({ failedCompanies: 1, snapshots: 0 });
    expect(err.mock.calls.some((c) => String(c[0]).includes("[revenue-daily] agent run failed company=co1 agent=bad deal=a"))).toBe(true);
    err.mockRestore();
  });

  it(`at most ${DEALS_AT_ONCE} deals run at once`, async () => {
    st.agents = [agent("ag")];
    st.deals = Array.from({ length: DEALS_AT_ONCE + 3 }, (_, i) => deal(`d${i}`));
    const gates = st.deals.map((d) => {
      const g = defer();
      st.hold.set(`ag@${(d as { id: string }).id}`, g);
      return g;
    });
    const run = runRevenueDaily(admin, NOW);
    await new Promise((r) => setTimeout(r, 20));
    expect(st.inFlight).toBe(DEALS_AT_ONCE);
    for (const g of gates) g.resolve();
    expect((await run).fired).toBe(DEALS_AT_ONCE + 3);
    expect(st.maxInFlight).toBe(DEALS_AT_ONCE);
  });
});
