import { describe, it, expect, vi } from "vitest";

/**
 * The rep's "today" comes from their latest knock's device-tz local_date (review 2026-12-14). A failed read fell back
 * to UTC today, which moved the window: a rep behind UTC working in the evening saw an empty "today". It now throws,
 * and the todays-metrics route answers its honest error instead.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => { throw new Error("cookie client reached"); } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/supabase/paginate", () => ({ fetchAllPaged: async () => [] }));

import { getTodaysMetrics } from "../doorlog";

function db(latest: { data: unknown; error: { message: string } | null }) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "lte", "in", "is", "not", "order", "limit", "range"]) q[m] = () => q;
  q.maybeSingle = async () => latest;
  q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null, count: 0 });
  return { from: () => q } as never;
}

describe("getTodaysMetrics — the latest-knock read", () => {
  it("throws when the read fails, rather than windowing on UTC today", async () => {
    await expect(getTodaysMetrics("rep1", "day", db({ data: null, error: { message: "timeout" } }))).rejects.toThrow(/latest knock read failed/);
  });
  it("a rep with no knocks yet still gets the UTC fallback", async () => {
    await expect(getTodaysMetrics("rep1", "day", db({ data: null, error: null }))).resolves.toBeTruthy();
  });
});

describe("getTodaysMetrics — a wrong phone clock", () => {
  it("ignores a knock dated after any real today", async () => {
    const lte: Array<[string, string]> = [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "gte", "in", "is", "not", "order", "limit", "range"]) q[m] = () => q;
    q.lte = (k: string, v: string) => { lte.push([k, v]); return q; };
    q.maybeSingle = async () => ({ data: null, error: null });
    q.then = (res: (v: unknown) => unknown) => res({ data: [], error: null, count: 0 });
    await getTodaysMetrics("rep1", "day", { from: () => q } as never);
    const cap = new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);
    expect(lte).toContainEqual(["local_date", cap]);
  });
});
