import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

/**
 * GET /api/coach/kpi/compute-cron — scheduled KPI snapshot persistence. Security boundary: it must run ONLY
 * for the scheduler. Locks: 503 when CRON_SECRET is unset (disabled, not open), and 401 on a wrong/missing
 * Bearer. constantTimeEqual is the REAL comparator. The admin client is mocked but never reached on the
 * auth-failure paths.
 */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const req = (authHeader: string | null) =>
  ({ headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? authHeader : null) } }) as unknown as Parameters<typeof GET>[0];

/** insert(...).select("id, computed_at") as PostgREST answers it: the new rows' ids and times, or the error. */
const insertAnswer = (rows: unknown[], error: unknown = null) => ({
  select: () => Promise.resolve(error ? { data: null, error } : { data: rows.map((_, i) => ({ id: `new-${i}`, computed_at: "2026-12-24T12:00:00.000Z" })), error: null }),
});

const savedSecret = process.env.CRON_SECRET;
beforeEach(() => {
  delete process.env.CRON_SECRET;
});
afterEach(() => {
  if (savedSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = savedSecret;
});

describe("GET /api/coach/kpi/compute-cron — auth", () => {
  it("503 (disabled) when CRON_SECRET is unset — never open by default", async () => {
    expect((await GET(req("Bearer anything"))).status).toBe(503);
  });

  it("401 on a wrong Bearer token", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
  });

  it("401 on a missing Authorization header", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    expect((await GET(req(null))).status).toBe(401);
  });

  it("runs cleanly with no agents → computed:0 (no crash on empty data)", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [], error: null }),
      from: () => {
        const chain: Record<string, unknown> = {};
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.in = () => chain;
        chain.limit = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
        return chain;
      },
    });
    const res = await GET(req("Bearer s3cret-value"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ computed: 0, snapshots: 0, scannedAgents: 0, bounded: false });
  });

  it("persists BOTH the live 'current' snapshot AND an immutable monthly ('YYYY-MM') one per metric", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const inserts: { metric: string; period: string }[] = [];
    let insertCalls = 0;
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.eq = () => chain;
        chain.in = () => chain;
        chain.delete = () => chain;
        chain.insert = (obj: { metric: string; period: string } | { metric: string; period: string }[]) => {
          insertCalls += 1;
          const list = Array.isArray(obj) ? obj : [obj];
          for (const o of list) inserts.push({ metric: o.metric, period: o.period });
          return insertAnswer(list);
        };
        chain.not = () => chain;
        chain.lt = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null } // distinct-agents scan
                : {
                    // one agent's sessions (agent_id needed — the cron batches the read then groups by it)
                    data: [
                      {
                        id: "s1",
                        company_id: "co1",
                        agent_id: "a1",
                        outcome: "sold",
                        deal_value: 100,
                        started_at: "2026-07-01T10:00:00.000Z",
                        ended_at: "2026-07-01T10:30:00.000Z",
                      },
                    ],
                    error: null,
                  }
            );
          }
          return resolve({ data: [], error: null }); // kpi_snapshot delete → no-op
        };
        return chain;
      },
    });

    const res = await GET(req("Bearer s3cret-value"));
    expect(res.status).toBe(200);
    const periods = new Set(inserts.map((i) => i.period));
    // Exactly two distinct periods: the live 'current' and one month key.
    expect(periods.has("current")).toBe(true);
    const monthKeys = [...periods].filter((p) => /^\d{4}-\d{2}$/.test(p));
    expect(monthKeys).toHaveLength(1);
    // Every metric was written under BOTH periods (6 Layer-1/2 metrics × 2 periods = 12 inserts).
    expect(inserts).toHaveLength(12);
    const currentMetrics = inserts.filter((i) => i.period === "current").map((i) => i.metric).sort();
    const monthMetrics = inserts.filter((i) => i.period === monthKeys[0]).map((i) => i.metric).sort();
    expect(monthMetrics).toEqual(currentMetrics);
    // ...in ONE insert for the agent, not twelve (2026-10-03: per-row writes ran past the 60 s budget daily).
    expect(insertCalls).toBe(1);
  });

  it("surfaces snapshot insert failures, and keeps the previous rows (no clear runs)", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let deleteCalls = 0;
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.eq = () => chain;
        chain.in = () => chain;
        chain.delete = () => { deleteCalls += 1; return chain; };
        chain.not = () => chain;
        chain.lt = () => chain;
        // Every insert FAILS. Since 2026-12-24 the insert runs first, so the previous rows are never cleared for a
        // write that did not land; the failure is still counted and logged, never swallowed.
        chain.insert = (rows: unknown[]) => insertAnswer(rows, { message: "insert failed" });
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null }
                : {
                    data: [
                      {
                        id: "s1",
                        company_id: "co1",
                        agent_id: "a1",
                        outcome: "sold",
                        deal_value: 100,
                        started_at: "2026-07-01T10:00:00.000Z",
                        ended_at: "2026-07-01T10:30:00.000Z",
                      },
                    ],
                    error: null,
                  }
            );
          }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });

    const res = await GET(req("Bearer s3cret-value"));
    expect(res.status).toBe(500) // dropped snapshots fail the run;
    const body = (await res.json()) as { snapshots: number; snapshotErrors: number };
    // 6 Layer-1/2 metrics × 2 periods = 12 attempted inserts, all failing → 0 snapshots, 12 surfaced errors.
    expect(body.snapshots).toBe(0);
    expect(body.snapshotErrors).toBe(12);
    expect(errSpy).toHaveBeenCalled(); // the failure is logged, not swallowed
    expect(deleteCalls).toBe(0); // the previous rows stay
  });

  // DATA-AS-ASSET (§3.1) — the frozen-month guarantee lives on the DELETE side, and that is the real
  // history-destruction risk: the idempotent replace clears a snapshot before re-inserting it, so if the
  // clear ever widened to "all periods for this (agent, metric)" — e.g. dropping the .eq("period") filter in
  // a refactor — every FROZEN past-month row would be wiped, silently destroying the longitudinal trajectory
  // the whole KPI system exists to build. The insert-side test above can't catch that (it would still insert
  // only current + this month). So assert the DELETE is period-scoped and only ever targets {current, this
  // month} — never a past month. A regression that broadens the clear fails here.
  it("only ever DELETES the 'current' + current-month snapshots — never a frozen past month (Data-as-Asset)", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const deletes: { periodScoped: boolean; periods: string[]; keeps: string | null }[] = [];
    const steps: string[] = [];
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        let isDelete = false;
        let deletePeriods: string[] = [];
        let deleteHasPeriodFilter = false;
        let deleteKeeps: string | null = null;
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.not = (col: string, op: string, val: string) => { if (isDelete && col === "id" && op === "in") deleteKeeps = val; return chain; };
        chain.lt = () => chain;
        chain.order = () => chain;
        chain.range = () => chain;
        chain.delete = () => {
          isDelete = true;
          return chain;
        };
        // The clear is batched per agent (2026-10-03): periods arrive as one .in("period", [...]) filter.
        chain.in = (col: string, val: unknown) => {
          if (isDelete && col === "period") {
            deleteHasPeriodFilter = true;
            deletePeriods = val as string[];
          }
          return chain;
        };
        chain.eq = () => chain;
        chain.insert = (rows: unknown[]) => { steps.push("insert"); return insertAnswer(rows); };
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null }
                : {
                    data: [
                      {
                        id: "s1",
                        company_id: "co1",
                        agent_id: "a1",
                        outcome: "sold",
                        deal_value: 100,
                        started_at: "2026-07-01T10:00:00.000Z",
                        ended_at: "2026-07-01T10:30:00.000Z",
                      },
                    ],
                    error: null,
                  }
            );
          }
          // kpi_snapshot delete resolves here — record its scope, then reset for the chain's next use.
          if (isDelete) {
            deletes.push({ periodScoped: deleteHasPeriodFilter, periods: deletePeriods, keeps: deleteKeeps });
            steps.push("delete");
            isDelete = false;
            deleteHasPeriodFilter = false;
            deletePeriods = [];
            deleteKeeps = null;
          }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });

    const res = await GET(req("Bearer s3cret-value"));
    expect(res.status).toBe(200);
    // One clear for the agent (batched 2026-10-03), scoped by an explicit period filter.
    expect(deletes).toHaveLength(1);
    expect(deletes.every((d) => d.periodScoped)).toBe(true);
    // The only periods ever cleared are 'current' and THIS UTC month — never a frozen past month.
    const now = new Date();
    const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const clearedPeriods = new Set(deletes.flatMap((d) => d.periods));
    expect([...clearedPeriods].sort()).toEqual(["current", thisMonth].sort());
    // 2026-12-24: the new rows are written first, and the clear spares exactly them.
    expect(steps).toEqual(["insert", "delete"]);
    expect(deletes[0]?.keeps).toBe(`(${Array.from({ length: 12 }, (_, i) => `new-${i}`).join(",")})`);
  });

  // 2026-10-03: per-(metric, period) writes made 24 round trips an agent; 12 agents ran past the 60 s budget on
  // every run from 2026-09-27, and the last agents lost their snapshots each day. One clear + one insert each.
  it("costs ONE delete and ONE insert per agent, however many metrics and periods", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    let deleteCalls = 0;
    let insertCalls = 0;
    let inserted = 0;
    const agents = ["a1", "a2", "a3"];
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: agents.map((a) => ({ company_id: "co1", agent_id: a })), error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        let isDelete = false;
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.eq = () => chain;
        chain.in = () => chain;
        chain.delete = () => { isDelete = true; return chain; };
        chain.insert = (rows: unknown[]) => { insertCalls += 1; inserted += rows.length; return insertAnswer(rows); };
        chain.not = () => chain;
        chain.lt = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: agents.map((a) => ({ company_id: "co1", agent_id: a })), error: null }
                : { data: agents.map((a, i) => ({ id: `s${i}`, company_id: "co1", agent_id: a, outcome: "sold", deal_value: 100, started_at: "2026-07-01T10:00:00.000Z", ended_at: "2026-07-01T10:30:00.000Z" })), error: null }
            );
          }
          if (isDelete) { deleteCalls += 1; isDelete = false; }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });
    const body = (await (await GET(req("Bearer s3cret-value"))).json()) as { snapshots: number; computed: number };
    expect(body.computed).toBe(3);
    expect(deleteCalls).toBe(3);
    expect(insertCalls).toBe(3);
    expect(inserted).toBe(36); // 3 agents x 6 metrics x 2 periods
    expect(body.snapshots).toBe(36);
  });

  it("a failed clear after the insert keeps the new rows beside the older ones, and is counted, not silent", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let insertCalls = 0;
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        let isDelete = false;
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.eq = () => chain;
        chain.in = () => chain;
        chain.delete = () => { isDelete = true; return chain; };
        chain.insert = (rows: unknown[]) => { insertCalls += 1; return insertAnswer(rows); };
        chain.not = () => chain;
        chain.lt = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null }
                : { data: [{ id: "s1", company_id: "co1", agent_id: "a1", outcome: "sold", deal_value: 100, started_at: "2026-07-01T10:00:00.000Z", ended_at: "2026-07-01T10:30:00.000Z" }], error: null }
            );
          }
          if (isDelete) { isDelete = false; return resolve({ data: null, error: { message: "delete failed" } }); }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });
    const res = await GET(req("Bearer s3cret-value"));
    const body = (await res.json()) as { snapshots: number; snapshotErrors: number; olderKept: number };
    expect(insertCalls).toBe(1);
    expect(body.snapshots).toBe(12); // the new rows landed; the reader takes the newest per month
    expect(body.snapshotErrors).toBe(0);
    expect(body.olderKept).toBe(1);
    expect(res.status).toBe(200);
    expect(errSpy).toHaveBeenCalled();
  });

  it("an insert that does not return every new id clears nothing, so it can never remove what it just wrote", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let deleteCalls = 0;
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
        chain.order = () => chain;
        chain.range = () => chain;
        chain.eq = () => chain;
        chain.in = () => chain;
        chain.not = () => chain;
        chain.lt = () => chain;
        chain.delete = () => { deleteCalls += 1; return chain; };
        chain.insert = (rows: unknown[]) => insertAnswer(rows.slice(1));
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve(
              chain._enum
                ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null }
                : { data: [{ id: "s1", company_id: "co1", agent_id: "a1", outcome: "sold", deal_value: 100, started_at: "2026-07-01T10:00:00.000Z", ended_at: "2026-07-01T10:30:00.000Z" }], error: null }
            );
          }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });
    const body = (await (await GET(req("Bearer s3cret-value"))).json()) as { snapshots: number; olderKept: number };
    expect(deleteCalls).toBe(0);
    expect(body.snapshots).toBe(12);
    expect(body.olderKept).toBe(1);
    expect(errSpy).toHaveBeenCalled();
  });
  // Cron review 2026-12-14: an agent who moved companies had both companies' sessions blended into one snapshot
  // under one company_id. Work is keyed by (company, agent): each company gets its own snapshot from its own sessions.
  it("keeps a moved agent's companies apart — one clear and one insert per company, each from its own sessions", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const deletesByCompany: string[] = [];
    const insertsByCompany = new Map<string, number>();
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }, { company_id: "co2", agent_id: "a1" }], error: null }),
      from: (t: string) => {
        const chain: Record<string, unknown> = {};
        let isDelete = false;
        let co = "";
        chain.select = () => chain;
        chain.order = () => chain;
        chain.range = () => chain;
        chain.in = () => chain;
        chain.eq = (col: string, val: string) => { if (col === "company_id") co = val; return chain; };
        chain.delete = () => { isDelete = true; return chain; };
        chain.insert = (rows: { company_id: string; metric: string; value: number | null }[]) => {
          for (const r of rows) insertsByCompany.set(r.company_id, (insertsByCompany.get(r.company_id) ?? 0) + 1);
          return insertAnswer(rows);
        };
        chain.not = () => chain;
        chain.lt = () => chain;
        chain.then = (resolve: (v: unknown) => unknown) => {
          if (t === "coaching_sessions") {
            return resolve({
              data: [
                { id: "s1", company_id: "co1", agent_id: "a1", outcome: "sold", deal_value: 100, started_at: "2026-07-01T10:00:00.000Z", ended_at: "2026-07-01T10:30:00.000Z" },
                { id: "s2", company_id: "co2", agent_id: "a1", outcome: "not_sold", deal_value: null, started_at: "2026-07-02T10:00:00.000Z", ended_at: "2026-07-02T10:30:00.000Z" },
              ],
              error: null,
            });
          }
          if (isDelete) { deletesByCompany.push(co); isDelete = false; }
          return resolve({ data: [], error: null });
        };
        return chain;
      },
    });
    const res = await GET(req("Bearer s3cret-value"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { computed: number; scannedAgents: number };
    expect(body.computed).toBe(2);
    expect(body.scannedAgents).toBe(2);
    expect(deletesByCompany.sort()).toEqual(["co1", "co2"]);
    expect(insertsByCompany.get("co1")).toBe(12);
    expect(insertsByCompany.get("co2")).toBe(12);
  });
});
