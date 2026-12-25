import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const adminCalls: Array<{ table: string; filters: Array<[string, string, unknown]> }> = [];
let adminError: { message: string } | null = null;
let adminRows: Array<{ rep_id: string; total: number }> = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const rec = { table, filters: [] as Array<[string, string, unknown]> };
      adminCalls.push(rec);
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (rec.filters.push(["eq", c, v]), q),
        in: (c: string, v: unknown) => (rec.filters.push(["in", c, v]), q),
        gte: (c: string, v: unknown) => (rec.filters.push(["gte", c, v]), q),
        order: () => q,
        range: async () => ({ data: adminError ? null : adminRows.filter((r) => (rec.filters.find((f) => f[1] === "rep_id")?.[2] as string[]).includes(r.rep_id)), error: adminError }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })) }));
const adoption = vi.fn();
vi.mock("../adoptionRead", () => ({ readAdoptionInputs: (...a: unknown[]) => adoption(...a) }));

import { readDailyInsights } from "../dailyInsightsRead";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const at = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
type Row = Record<string, unknown>;

/** The caller's client: what RLS lets them read. A stats row of a call their call read did not return stands for a leak. */
function callerDb(tables: Record<string, Row[] | { error: { code?: string; message: string } }>) {
  return {
    from: (table: string) => {
      const t = tables[table];
      const out = async () => (Array.isArray(t) ? { data: t, error: null } : { data: null, error: t?.error ?? { message: "no table" } });
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "gte", "not"]) q[m] = () => q;
      q.limit = out;
      q.range = out;
      return q;
    },
  } as never;
}
const stat = (sid: string, rep: string, talk: number) => ({ session_id: sid, rep_id: rep, transcript_version: 1, talk_ratio_time: talk, longest_rep_monologue_ms: 1, longest_customer_story_ms: 1, interactivity: 5, patience_ms: 800, rep_questions_per_hour: 10, rep_wpm: 150 });

beforeEach(() => {
  adminCalls.length = 0;
  adminError = null;
  adminRows = [];
  adoption.mockReset();
});

describe("readDailyInsights", () => {
  it("counts only the calls the caller's own read returned, and reads scores pinned to the company for those reps", async () => {
    // The caller sees 25 calls of r1 (older) and one recent call of r1; a stats row of a hidden call ("hidden") of r9 is dropped.
    const calls = Array.from({ length: 25 }, (_, i) => ({ sessionId: `c${i}`, repId: "r1", startedAt: at(10), version: 1 }));
    calls.push({ sessionId: "recent", repId: "r1", startedAt: at(1), version: 1 });
    adoption.mockResolvedValue({ sessionsInWindow: 26, calls, hitsByTracker: new Map(), smartUnread: new Set() });
    const stats = calls.map((c) => stat(c.sessionId, "r1", c.sessionId === "recent" ? 0.99 : 0.5));
    stats.push(stat("hidden", "r9", 1));
    const r = await readDailyInsights(callerDb({ keyword_trackers_live: [], session_interaction_stats: stats }), "co1", 7, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.unusual.baselineCalls).toBe(26);
    expect(r.unusual.calls.map((c) => c.sessionId)).toEqual(["recent"]);
    const scoreRead = adminCalls.find((c) => c.table === "pitch_scores_by_channel")!;
    expect(scoreRead.filters).toContainEqual(["eq", "company_id", "co1"]);
    expect(scoreRead.filters).toContainEqual(["in", "rep_id", ["r1"]]);
    expect(adminCalls.map((c) => c.table)).toEqual(["pitch_scores_by_channel"]);
  });

  it("is a failure, never 'nothing moved', when a read fails", async () => {
    adoption.mockResolvedValue({ sessionsInWindow: 0, calls: [{ sessionId: "c1", repId: "r1", startedAt: at(1), version: 1 }], hitsByTracker: new Map(), smartUnread: new Set() });
    expect(await readDailyInsights(callerDb({ keyword_trackers_live: { error: { code: "XX000", message: "boom" } } }), "co1", 7, NOW)).toEqual({ ok: false, what: "trackers" });
    expect(await readDailyInsights(callerDb({ keyword_trackers_live: [], session_interaction_stats: { error: { message: "boom" } } }), "co1", 7, NOW)).toEqual({ ok: false, what: "stats" });
    adminError = { message: "boom" };
    expect(await readDailyInsights(callerDb({ keyword_trackers_live: [], session_interaction_stats: [stat("c1", "r1", 0.5)] }), "co1", 7, NOW)).toEqual({ ok: false, what: "scores" });
    adoption.mockResolvedValue(null);
    expect(await readDailyInsights(callerDb({ keyword_trackers_live: [] }), "co1", 7, NOW)).toEqual({ ok: false, what: "calls" });
  });

  it("reads the recent days plus the 28 before, no further", async () => {
    adoption.mockResolvedValue({ sessionsInWindow: 0, calls: [], hitsByTracker: new Map(), smartUnread: new Set() });
    await readDailyInsights(callerDb({ keyword_trackers_live: [], session_interaction_stats: [] }), "co1", 7, NOW);
    expect(adoption.mock.calls[0]![2]).toBe(at(35));
  });
});
