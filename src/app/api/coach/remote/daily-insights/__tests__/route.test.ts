import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * GET /api/coach/remote/daily-insights (C-CI-91). Pinned: managers only; the period is 1 or 7 days; the counts come
 * from the caller's own client (readDailyInsights gets it); a failed read is a 500, never "nothing moved"; names of the
 * reps on unusual calls come through the caller's client; the minimums are returned so the screen can say them.
 */
const st = vi.hoisted(() => ({
  mgr: { userId: "m1", companyId: "co1" } as unknown,
  result: null as unknown,
  args: [] as unknown[],
  profiles: [] as Array<{ id: string; full_name: string | null }>,
  profilesFail: false,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => st.mgr)));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const callerDb = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    let ids: string[] = [];
    b.select = () => b;
    b.order = () => b;
    b.in = (_c: string, v: string[]) => ((ids = v), b);
    b.range = async () => (t !== "profiles" || st.profilesFail ? { data: null, error: { message: "boom" } } : { data: st.profiles.filter((p) => ids.includes(p.id)), error: null });
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));
vi.mock("@/lib/coach/remote/dailyInsightsRead", () => ({ readDailyInsights: vi.fn(async (...a: unknown[]) => ((st.args = a), st.result)) }));

import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async (q = "") => { const r = await GET(new NextRequest(`http://x/api/coach/remote/daily-insights${q}`)); return { status: r.status, j: await r.json() }; };
const ok = (calls: Array<{ sessionId: string; repId: string; startedAt: string; kinds: string[] }> = []) => ({
  ok: true, recentDays: 7, baseDays: 28, calls: 40, trackersCapped: false,
  trackers: { trends: [], unchanged: 0, withheld: 0, considered: 0 },
  unusual: { baselineCalls: 40, needed: 0, calls, more: 0 },
  top: { topReps: 0, restReps: 0, behaviors: [], reason: "not_enough_scored" },
});

beforeEach(() => {
  st.mgr = { userId: "m1", companyId: "co1" };
  st.result = ok();
  st.args = [];
  st.profiles = [];
  st.profilesFail = false;
});

describe("daily insights route", () => {
  it("managers only, and only a 1- or 7-day period", async () => {
    st.mgr = null;
    expect((await get()).status).toBe(403);
    st.mgr = { userId: "m1", companyId: "co1" };
    expect((await get("?days=30")).status).toBe(400);
    expect((await get("?days=abc")).status).toBe(400);
    expect((await get("?days=1")).status).toBe(200);
    expect(st.args[1]).toBe("co1");
    expect(st.args[2]).toBe(1);
    expect(st.args[0]).toBe(callerDb);
  });

  it("defaults to 7 days and returns the minimums and the top-performer rule", async () => {
    const { status, j } = await get();
    expect(status).toBe(200);
    expect(j.days).toBe(7);
    expect(j.rules).toMatchObject({ minRecentCalls: 10, minBaseCalls: 20, minGroupCalls: 10, minBaseline: 20 });
    expect(j.rules.topRule).toMatch(/top quarter of reps by average call score/);
  });

  it("names the reps on unusual calls through the caller's client", async () => {
    st.result = ok([{ sessionId: "s1", repId: "r1", startedAt: "2026-12-25T10:00:00Z", kinds: ["talked_most"] }, { sessionId: "s2", repId: "r2", startedAt: "2026-12-25T09:00:00Z", kinds: ["long_monologue"] }]);
    st.profiles = [{ id: "r1", full_name: "Ana Diaz" }];
    const { j } = await get();
    expect(j.unusual.calls.map((c: { repName: string }) => c.repName)).toEqual(["Ana Diaz", "Unnamed teammate"]);
  });

  it("a failed read is a 500, never an empty board", async () => {
    st.result = { ok: false, what: "stats" };
    expect(await get()).toEqual({ status: 500, j: { error: "Couldn't build today's insights." } });
    st.result = ok([{ sessionId: "s1", repId: "r1", startedAt: "2026-12-25T10:00:00Z", kinds: ["talked_most"] }]);
    st.profilesFail = true;
    expect((await get()).status).toBe(500);
  });

  it("the route never uses the service role", () => {
    const src = readFileSync(join(__dirname, "..", "route.ts"), "utf8");
    expect(src).not.toMatch(/createAdminClient|supabase\/admin/);
  });
});
