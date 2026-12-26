import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * cx56 proof (finding F3): daily.concurrent.test.ts pins "a refused claim ... the company fails so it is retried" with a
 * MOCKED runAgent that throws when its claim throws. The real runAgent never throws there: it catches the claim's error,
 * records "Couldn't claim this run, so it didn't act." and returns acted:false. So with the real runner a claim the
 * database refused leaves fireCloseDateAgents answering a number, the snapshots are written, the company is marked done
 * for the day and no later slot retries it, which daily.ts's own comment says cannot happen. A close date that is today
 * (or a next call that is today) is then never fired: tomorrow it is out of the window. FAILS today.
 */
const st = vi.hoisted(() => ({ runs: [] as Array<Record<string, unknown>>, snapshots: 0 }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the test passes its own client"); } }));
vi.mock("../../prospects", () => ({
  listProspects: vi.fn(async () => [{ id: "a", repId: "r1", name: "a", status: "open", amount: 100, nextCallDate: null, closeDate: "2026-11-27", lastCallAt: "2026-11-26T00:00:00Z", createdAt: "2026-11-25T00:00:00Z", nextTodo: null }]),
}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: async () => new Set<string>() }));
import { runRevenueDaily } from "../daily";

const AGENT = { id: "ag", company_id: "co1", owner_id: "m", name: "Close soon", trigger: { kind: "close_date_near", days: 7 }, actions: [{ kind: "notify", to: "owner" }], created_at: "2026-11-01T00:00:00Z" };
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "eq", "is", "in", "like", "limit", "gte", "lt", "neq", "contains"]) q[m] = () => q;
    q.range = (f: number) => Promise.resolve({ data: f > 0 ? [] : table === "companies" ? [{ id: "co1", timezone: "UTC" }] : table === "agents" ? [AGENT] : [], error: null });
    q.maybeSingle = async () => (table === "remote_prospects_current" ? { data: { id: "a", name: "a", rep_id: "r1", status: "open", stage_label: null, amount: 100 }, error: null } : { data: null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: null, count: 0, error: null });
    q.insert = (rows: unknown) => {
      const p = (async () => {
        if (table === "agent_fires") return { error: { code: "XX000", message: "claims down" } };
        if (table === "agent_runs") st.runs.push(rows as Record<string, unknown>);
        if (table === "deal_warning_snapshots") st.snapshots += Array.isArray(rows) ? rows.length : 1;
        return { error: null };
      })() as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ single: async () => ({ data: { id: 1 }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;

beforeEach(() => {
  st.runs = [];
  st.snapshots = 0;
});

describe("cx56: a claim the database refused, with the real runAgent", () => {
  it("the company is retried by a later slot (no snapshots, counted failed), as daily.ts says", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runRevenueDaily(admin, new Date("2026-11-27T12:00:00Z"));
    // The real runner recorded the refusal rather than throwing (the shipped test's mock throws instead).
    expect(st.runs.map((x) => x.skipped)).toEqual(["Couldn't claim this run, so it didn't act."]);
    expect(r.failedCompanies).toBe(1);
    expect(st.snapshots).toBe(0);
  });
});
