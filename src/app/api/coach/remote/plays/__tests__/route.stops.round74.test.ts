import { describe, it, expect, vi } from "vitest";

/** /api/coach/remote/plays (gap C-AI-48, 0619): the stops are read for the plays shown, not capped company-wide. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "r1", companyId: "co1" } as { userId: string; companyId: string } | null, manager: null as null | { userId: string; companyId: string } }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireSalesCoachManager: vi.fn(async () => auth.manager),
    salesCoachManagerOrRefusal: vi.fn(async (_req: unknown, msg: string) => auth.manager ?? NextResponse.json({ error: msg }, { status: 403 })),
  };
});
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: async () => ({ timezone: "UTC", workweekStart: 1, scheduleName: null }), todayInTz: () => "2027-01-10" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

/**
 * Cross-exam round 74 (failed on 9f4180b68, fixed by reading the stops by play id): the list/live read takes the 200 newest plays but the first 1000
 * stops of the whole company, unfiltered and unordered (PostgREST then returns heap order, oldest first). Once a company
 * has over 1000 stops, a play stopped today is missing its stop and is shown "on" in the live guide and the list.
 * The mock honours .limit() and returns stops in insertion order, as Postgres does for an unordered scan.
 */
const h = vi.hoisted(() => ({ plays: [] as unknown[], stops: [] as unknown[], trackers: [] as unknown[] }));
function chain(table: string) {
  const q: Record<string, unknown> = {};
  let lim = Infinity;
  let only: { col: string; vals: unknown[] } | null = null;
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  q.in = (col: string, vals: unknown[]) => ((only = { col, vals }), q);
  q.limit = (n: number) => ((lim = n), q);
  const rows = () =>
    (table === "sales_plays" ? h.plays : table === "sales_play_stops" ? h.stops : h.trackers)
      .filter((r) => !only || only.vals.includes((r as Record<string, unknown>)[only.col]))
      .slice(0, lim);
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(res, rej);
  return q;
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: (t: string) => chain(t) }) }));

import { GET } from "../route";

const T1 = "11111111-1111-4111-8111-111111111111";
const req = (url: string) => {
  const r = new Request(url) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};

describe("round 74: a stopped play past the company's first 1000 stops", () => {
  it("shows as ended, and no longer guides reps on their live calls", async () => {
    auth.ctx = { userId: "r1", companyId: "co1" };
    h.trackers = [{ id: T1, name: "Ask for the budget", phrases: ["budget"], side: "rep", kind: "keyword", active: true, draft: false }];
    h.stops = Array.from({ length: 1000 }, (_, i) => ({ play_id: `old-${i}`, stopped_at: "2026-06-01T00:00:00Z" }));
    h.stops.push({ play_id: "today-play", stopped_at: "2027-01-10T09:00:00Z" });
    h.plays = [{ id: "today-play", name: "Spring bundle", why: null, tracker_ids: [T1], rep_ids: null, starts_on: "2027-01-01", ends_on: null, created_at: "2027-01-01T00:00:00Z", created_by: "m1" }];
    const live = await (await GET(req("http://t/api/coach/remote/plays?live=1"))).json();
    expect(live.plays).toEqual([]);
    const list = await (await GET(req("http://t/api/coach/remote/plays"))).json();
    expect(list.plays[0].status).toBe("ended");
  });
});
