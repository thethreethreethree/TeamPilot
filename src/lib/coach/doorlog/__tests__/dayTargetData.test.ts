import { describe, it, expect, vi } from "vitest";
import { getOrFreezeDayTarget, WINDOW_DAYS } from "../dayTargetData";

vi.mock("server-only", () => ({}));

/**
 * Day-target read layer (Phase 04): reads the manager goal + 30-day door/pitch counts, calls the pure engine,
 * and freezes. These pin the three paths — already-frozen (no recompute), no-goal (empty state, no freeze),
 * and compute-and-freeze — with a mocked caller-scoped db. The ratio arithmetic itself is the engine's own tests.
 */

type Counts = { doors: number; sold: number; presentations: number };

/** A minimal chainable Supabase mock. Each .from(table) returns a thenable builder; terminals resolve from opts. */
function mockDb(opts: {
  frozen?: Record<string, unknown> | null;
  goal?: number | null;
  saleValueCents?: number | null;
  counts?: Counts;
  onInsert?: (row: Record<string, unknown>) => void;
  /** A table whose read fails (2026-11-23). */
  failTable?: string;
}) {
  const from = (table: string) => {
    let outcomeSold = false;
    // All three counts now come from door_knocks, so the table no longer tells them apart: doors is
    // unfiltered, sold is .eq("outcome","sold"), and presentations is .neq("outcome","no_answer").
    // The stub has to watch the FILTER, not the table, or two of the three resolve to the same number.
    let spokenTo = false;
    const builder: Record<string, unknown> = {};
    const chain = () => builder;
    builder.select = chain;
    builder.eq = (col: string, val: unknown) => { if (col === "outcome" && val === "sold") outcomeSold = true; return builder; };
    builder.neq = (col: string, val: unknown) => { if (col === "outcome" && val === "no_answer") spokenTo = true; return builder; };
    builder.gte = chain;
    builder.lte = chain;
    // 0455's latest-choice read (.order().limit().maybeSingle()); no table branch, so it resolves to "no choice".
    builder.order = chain;
    builder.limit = chain;
    // The worked-days read is paged (review 2026-12-14): page 0 is the builder itself; any later page is empty.
    builder.range = (from: number) => (from === 0 ? builder : { then: (res: (v: unknown) => unknown) => Promise.resolve(res({ data: [], error: null })) });
    builder.maybeSingle = async () => {
      if (opts.failTable === table) return { data: null, error: { code: "XX000", message: `${table} read failed` } };
      if (table === "rep_day_target") return { data: opts.frozen ?? null, error: null };
      if (table === "rep_daily_sales_goal") return { data: opts.goal == null ? null : { sales_goal: opts.goal, sale_value_cents: opts.saleValueCents ?? null }, error: null };
      return { data: null, error: null };
    };
    builder.insert = (row: Record<string, unknown>) => ({
      then: (res: (v: unknown) => unknown) => { opts.onInsert?.(row); return Promise.resolve(res({ error: null })); },
    });
    // The count queries are awaited directly on the builder (thenable).
    (builder as { then: unknown }).then = (res: (v: unknown) => unknown) => {
      if (opts.failTable === table) return Promise.resolve(res({ count: null, data: null, error: { code: "XX000", message: `${table} read failed` } }));
      const c = opts.counts ?? { doors: 0, sold: 0, presentations: 0 };
      const count = spokenTo ? c.presentations : outcomeSold ? c.sold : c.doors;
      return Promise.resolve(res({ count, error: null }));
    };
    return builder;
  };
  return { from } as unknown as Parameters<typeof getOrFreezeDayTarget>[0]["db"];
}

const base = { repId: "rep1", companyId: "co1", localDate: "2026-09-10" };

describe("getOrFreezeDayTarget", () => {
  it("returns the ALREADY-FROZEN row and never recomputes/inserts", async () => {
    const insert = vi.fn();
    const db = mockDb({
      frozen: { doors_target: 80, presentations_target: 18, sold_target: 2, used_starter: false, sales_goal: 2, close_ratio: 0.11, contact_ratio: 0.23 },
      onInsert: insert,
    });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.frozen).toBe(true);
    expect(r.doorsTarget).toBe(80);
    expect(r.qualified).toBe(true);
    expect(insert).not.toHaveBeenCalled();
  });

  it("no manager goal → the goal is DERIVED, not an empty screen", async () => {
    /*
     * This used to assert the empty state, and the founder asked for the
     * opposite (2026-09-10): "I want the daily goal to be automatically decided
     * by OUR AI system". Measured against production the same day, the company
     * had 613 door knocks, zero recorded sales, and no company quota — so every
     * rep in the business opened the app to "No daily goal set yet" and nothing
     * else, indefinitely, because nobody had ever set a row.
     *
     * A manager's row still wins where one exists; this is the fallback.
     */
    const insert = vi.fn();
    const db = mockDb({ frozen: null, goal: null, onInsert: insert });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.salesGoal).toBeGreaterThanOrEqual(1);
    expect(r.doorsTarget).toBeGreaterThan(0);
    expect(r.goalBasis).not.toBe("manager");
    expect(r.frozen).toBe(false);
    // And it IS frozen for the day, so the number cannot move under the rep
    // between one open and the next.
    expect(insert).toHaveBeenCalled();
  });

  it("a manager's goal still wins over the derivation", async () => {
    // Deriving is the fallback, not a replacement. A human deciding a person's
    // target is not something to take away from them.
    const db = mockDb({ frozen: null, goal: 4, onInsert: vi.fn() });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.salesGoal).toBe(4);
    expect(r.goalBasis).toBe("manager");
  });

  it("qualified rep: computes the target from 30-day counts and FREEZES it", async () => {
    // 30d: 200 doors, 44 presentations, 5 sales → close 5/44≈0.1136, contact 44/200=0.22.
    // goal 2 → presentations ceil(2/0.1136)=18, doors ceil(18/0.22)=82.
    const captured: Record<string, unknown>[] = [];
    const db = mockDb({ frozen: null, goal: 2, counts: { doors: 200, sold: 5, presentations: 44 }, onInsert: (r) => captured.push(r) });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.frozen).toBe(false);
    expect(r.qualified).toBe(true);
    expect(r.usedStarter).toBe(false);
    expect(r.soldTarget).toBe(2);
    expect(r.presentationsTarget).toBe(18);
    expect(r.doorsTarget).toBe(82);
    // froze exactly one row, on the caller's own rep/company, for today
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({ rep_id: "rep1", company_id: "co1", local_date: "2026-09-10", doors_target: 82 });
  });

  it("thin history (below the qualify threshold) → starter ratios, still frozen", async () => {
    // 8 presentations (< 10) → not qualified → starter ratios → 18 / 80 for goal 2.
    const db = mockDb({ frozen: null, goal: 2, counts: { doors: 30, sold: 1, presentations: 8 } });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.qualified).toBe(false);
    expect(r.usedStarter).toBe(true);
    expect(r.doorsTarget).toBe(80);
  });

  it("passes the manager-set $-per-sale (cents) through to the view for the cash box", async () => {
    const db = mockDb({ frozen: null, goal: 2, saleValueCents: 18500, counts: { doors: 30, sold: 1, presentations: 8 } });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.saleValueCents).toBe(18500);
  });

  it("null $-per-sale when the manager hasn't set one (cash box degrades to sales-to-goal)", async () => {
    const db = mockDb({ frozen: null, goal: 2, counts: { doors: 30, sold: 1, presentations: 8 } });
    const r = await getOrFreezeDayTarget({ ...base, db });
    expect(r.saleValueCents).toBeNull();
  });

  it("WINDOW_DAYS is 30", () => expect(WINDOW_DAYS).toBe(30));

  // 2026-11-23: every read feeds a target frozen for the whole day. A failed read must not freeze a wrong one.
  for (const table of ["rep_daily_sales_goal", "rep_day_target", "door_knocks_live"]) {
    it(`a failed ${table} read throws and freezes NOTHING (not a target computed from zeros)`, async () => {
      const insert = vi.fn();
      const db = mockDb({ goal: 3, counts: { doors: 400, sold: 12, presentations: 90 }, onInsert: insert, failTable: table });
      await expect(getOrFreezeDayTarget({ ...base, db })).rejects.toMatchObject({ message: `${table} read failed` });
      expect(insert).not.toHaveBeenCalled();
    });
  }
});
