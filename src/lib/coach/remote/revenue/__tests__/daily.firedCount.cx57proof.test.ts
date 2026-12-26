import { describe, it, expect, vi } from "vitest";

/**
 * cx57 proof (low): when one date agent stops before acting (failedBeforeActing, round 56), fireCloseDateAgents answers
 * null and runRevenueDaily adds nothing to `fired` for that company, so agents that DID act in the same pass are not
 * counted. The later slot can't count them either: their claims are taken and runAgent answers acted:false. The cron's
 * `fired` (its only record of how many date agents acted) is short for the day. FAILS today.
 */
vi.mock("server-only", () => ({}));
vi.mock("../../prospects", () => ({
  listProspects: vi.fn(async () => [
    { id: "d1", repId: "r1", name: "d1", status: "open", amount: 100, nextCallDate: null, closeDate: "2026-11-30", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null },
  ]),
}));
vi.mock("../../engage/agents", () => ({
  runAgent: vi.fn(async (_a: unknown, agent: { id: string }, _pid: string, _t: boolean, on: { claim: () => Promise<boolean> }) => {
    if (agent.id === "bad") return { ok: false, skipped: "Couldn't read the deal.", results: [], acted: false, failedBeforeActing: true };
    await on.claim();
    return { ok: true, skipped: null, results: [], acted: true };
  }),
}));
import { runRevenueDaily } from "../daily";

const agent = (id: string) => ({ id, company_id: "co1", owner_id: "m", name: id, trigger: { kind: "close_date_near", days: 7 }, actions: [] });
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "neq"]) q[m] = () => q;
    q.range = (f: number) => Promise.resolve({ data: f > 0 ? [] : table === "companies" ? [{ id: "co1", timezone: "UTC" }] : table === "agents" ? [agent("ok"), agent("bad")] : [], error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: null, count: 0, error: null });
    q.insert = async () => ({ error: null });
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;

describe("cx57: the nightly count of agents that acted", () => {
  it("counts the agent that acted even when another agent of the company stopped before acting", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runRevenueDaily(admin, new Date("2026-11-27T12:00:00Z"));
    expect(r.failedCompanies).toBe(1); // retried later (round 56), as intended
    expect(r.fired).toBe(1); // "ok" acted on d1 and is never counted again
  });
});
