import { describe, it, expect, vi } from "vitest";

/** /api/coach/remote/engage/stats (plan E2): per-flow and per-rep counts from what the caller can see; a failed read is a 500. */
const st = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "a", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC" })) }));
const data: Record<string, unknown[]> = {
  // e1 is old but active in the window; e2 is old and quiet, so it is not one of the window's people (review 2026-12-14).
  engage_enrolments: [{ id: "e1", flow_id: "f1", rep_id: "a", created_at: "2020-01-01T00:00:00Z" }, { id: "e2", flow_id: "f1", rep_id: "a", created_at: "2020-01-01T00:00:00Z" }],
  engage_activities: [{ id: 1, enrolment_id: "e1", step_index: 0, action: "complete_step", outcome: "follow_up", created_at: "2026-12-14T09:30:00Z" }],
  engage_flows: [{ id: "f1", name: "After the call", steps: [{ kind: "call" }] }],
};
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "gte", "in"]) q[m] = () => q;
      q.range = async (from: number) => (st.fail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : data[t], error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: data[t], error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";

describe("engage stats", () => {
  it("rolls up per flow, with names and connect rate", async () => {
    const j = await (await GET(new NextRequest("http://x/api?days=30"))).json();
    expect(j.byFlow[0]).toMatchObject({ name: "After the call", people: 1, calls: 1, stepsDone: 1, connectRate: 1 });
    expect(j.byRep[0]).toMatchObject({ key: "a", calls: 1 });
  });
  it("a failed read is a 500", async () => {
    st.fail = true;
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
    st.fail = false;
  });
  it("C-ENG-21: says when the caller's logged calls connected, in the company's zone", async () => {
    const j = await (await GET(new NextRequest("http://x/api?days=30"))).json();
    expect(j.bestTimes).toMatchObject({ calls: 1, outside: 0, best: [], timeZone: "UTC" });
    expect(j.bestTimes.cells.find((c: { day: number; band: number }) => c.day === 0 && c.band === 0)).toMatchObject({ calls: 1, connected: 1 });
  });
});

