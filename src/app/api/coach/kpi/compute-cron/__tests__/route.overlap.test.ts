import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * Cross-exam round 27: the compute-cron now inserts an agent's fresh snapshots and then clears every row of those metrics
 * and periods EXCEPT the ids it just wrote. trajectory.ts already names two overlapping runs as a real case ("two
 * overlapping cron runs can each insert a month's row"). With the new order, two runs that overlap on one agent clear
 * each other: A inserts, B inserts, A clears everything but A's ids (B's rows go), B clears everything but B's ids (A's
 * rows go), and the agent is left with NO current or this-month snapshot. The old clear-then-insert order left a
 * duplicate here, which the reader handled. Clearing only rows OLDER than the ones just written (computed_at) would keep
 * the newer run's rows.
 *
 * The fake table below is stateful, and each insert waits until both runs have inserted, which forces the interleaving.
 * Fixed in the same round: the clear now removes only rows older than the ones just written.
 */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const req = () => ({ headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? "Bearer s3cret-value" : null) } }) as unknown as Parameters<typeof GET>[0];
const saved = process.env.CRON_SECRET;
afterEach(() => {
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});

type Snap = { id: string; company_id: string; agent_id: string; metric: string; period: string; computed_at: string };

function fakeDb(opts: { gateInserts: number }) {
  const snap: Snap[] = [];
  let seq = 0;
  let arrived = 0;
  let open: () => void = () => {};
  const gate = new Promise<void>((r) => (open = r));
  const client = {
    rpc: async () => ({ data: [{ company_id: "co1", agent_id: "a1" }], error: null }),
    from: (t: string) => {
      const chain: Record<string, unknown> = {};
      let isDelete = false;
      const eqs: Array<[string, unknown]> = [];
      const ins: Array<[string, unknown[]]> = [];
      let keep: string[] | null = null;
      const lts: Array<[string, string]> = [];
      chain.lt = (c: string, v: string) => (lts.push([c, v]), chain);
      chain.select = (c: unknown) => { chain._enum = typeof c === "string" && c.includes("company_id"); return chain; };
      chain.order = () => chain;
      chain.range = () => chain;
      chain.limit = () => chain;
      chain.eq = (c: string, v: unknown) => (eqs.push([c, v]), chain);
      chain.in = (c: string, v: unknown[]) => (ins.push([c, v]), chain);
      chain.not = (c: string, op: string, v: string) => {
        if (c === "id" && op === "in") keep = v.replace(/^\(|\)$/g, "").split(",");
        return chain;
      };
      chain.delete = () => ((isDelete = true), chain);
      chain.insert = (rows: Array<Omit<Snap, "id" | "computed_at">>) => ({
        select: async () => {
          const written = rows.map((r) => ({ ...r, id: `r${++seq}`, computed_at: new Date(Date.now() + seq).toISOString() }));
          snap.push(...written);
          arrived += 1;
          if (arrived >= opts.gateInserts) open();
          await gate;
          return { data: written.map((w) => ({ id: w.id, computed_at: w.computed_at })), error: null };
        },
      });
      chain.then = (resolve: (v: unknown) => unknown) => {
        if (t === "coaching_sessions") {
          return resolve(
            chain._enum
              ? { data: [{ company_id: "co1", agent_id: "a1" }], error: null }
              : { data: [{ id: "s1", company_id: "co1", agent_id: "a1", outcome: "sold", deal_value: 100, started_at: "2026-07-01T10:00:00.000Z", ended_at: "2026-07-01T10:30:00.000Z" }], error: null },
          );
        }
        if (t === "kpi_snapshot" && isDelete) {
          const match = (s: Snap) =>
            eqs.every(([c, v]) => (s as Record<string, unknown>)[c] === v) &&
            ins.every(([c, v]) => v.includes((s as Record<string, unknown>)[c])) &&
            !(keep ?? []).includes(s.id) &&
            lts.every(([c, v]) => String((s as Record<string, unknown>)[c]) < v);
          const left = snap.filter((s) => !match(s));
          snap.splice(0, snap.length, ...left);
          return resolve({ data: [], error: null });
        }
        return resolve({ data: [], error: null });
      };
      return chain;
    },
  };
  return { client, snap };
}

describe("compute-cron: two runs that overlap on one agent", () => {
  it("leave the agent with its current and this-month snapshots (not none)", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const { client, snap } = fakeDb({ gateInserts: 2 });
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(client);
    const [a, b] = await Promise.all([GET(req()), GET(req())]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const periods = new Set(snap.filter((s) => s.agent_id === "a1").map((s) => s.period));
    expect(periods.has("current")).toBe(true);
    expect(snap.filter((s) => s.period === "current").length).toBeGreaterThanOrEqual(6);
  });

  it("control: two runs one after the other leave exactly one run's 12 rows", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const { client, snap } = fakeDb({ gateInserts: 1 });
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(client);
    expect((await GET(req())).status).toBe(200);
    expect((await GET(req())).status).toBe(200);
    expect(snap).toHaveLength(12);
    expect(new Set(snap.map((s) => s.period)).has("current")).toBe(true);
  });
});
