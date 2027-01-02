import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Cross-exam round 75 (0a73d87f5), kept as the fix's test: the compare read's cost. FAILED on 0a73d87f5 (documents the unbounded window):
 * one read from the EARLIEST started play's start to NOW — no end bound, though an ended play's calls stop at its end.
 * With one play from a year ago among the 20, every call of the year is read (paged stats + hits per 100 calls, plus
 * deal links), and when that read fails (fetchAllPaged's 200k refusal, a timeout) the whole comparison is a 500 while
 * each recent play's own report still works.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })), todayInTz: () => "2027-01-10" }));
const ad = vi.hoisted(() => ({ spans: [] as number[] }));
// A window wider than 90 days is too big to read (stands in for fetchAllPaged's refusal / the function timeout). The fix
// reads each play over its own days, so the window's width is from its start to its end (now, for an open play).
vi.mock("@/lib/coach/remote/adoptionRead", () => ({
  readAdoptionInputs: vi.fn(async (_db: unknown, _ids: string[], since: string, _stages: unknown, opts: { until?: string | null } = {}) => {
    const width = (opts.until ? Date.parse(opts.until) : Date.now()) - Date.parse(since);
    ad.spans.push(width);
    return width > 90 * 86_400_000 ? null : { sessionsInWindow: 0, calls: [], hitsByTracker: new Map(), smartUnread: new Set() };
  }),
}));
const T1 = "6a000000-0000-4000-8000-000000000001";
const tables = vi.hoisted(() => ({ t: {} as Record<string, unknown[]> }));
function chain(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "order", "range", "limit"]) q[m] = () => q;
  q.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: tables.t[table] ?? [], error: null }).then(res);
  return q;
}
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (t: string) => chain(t), rpc: async () => ({ data: [], error: null }) }) }));
import { GET } from "../route";

const playRow = (id: string, created: string, ends: string | null) => ({ id, name: id, why: null, tracker_ids: [T1], rep_ids: null, starts_on: created.slice(0, 10), ends_on: ends, created_at: created });
beforeEach(() => {
  // "Now" is fixed, so an open play's window is the same width whenever the test runs.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
  ad.spans = [];
  tables.t = {
    sales_plays: [playRow("6b000000-0000-4000-8000-000000000002", "2027-01-02T00:00:00Z", null), playRow("6b000000-0000-4000-8000-000000000001", "2026-01-05T00:00:00Z", "2026-01-09")],
    sales_play_stops: [],
    keyword_trackers: [{ id: T1, name: "Budget", created_at: "2025-12-01T00:00:00Z", live_at: null, starts_on: null, ends_on: null, channels: null, stages: null, kind: "keyword", active: true, draft: false }],
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("round 75: compare's read window", () => {
  it("a play that ended a year ago doesn't make the comparison read a year of calls and fail", async () => {
    const r = await GET(new Request("http://t/x") as never);
    // 0a73d87f5: one read since 2026-01-05 (the old play ran 5-9 Jan 2026) to now -> null -> 500 for both plays.
    expect(ad.spans.every((w) => w <= 90 * 86_400_000)).toBe(true);
    expect(r.status).toBe(200);
  });
});
