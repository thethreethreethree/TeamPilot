import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

/** /api/coach/remote/engage/stats (plan E2): per-flow and per-rep counts from what the caller can see; a failed read is a 500. */
const st = vi.hoisted(() => ({ fail: false, unfiltered: 0 }));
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
      // The filters are applied, so a read of every enrolment ever made would show up as extra people.
      let rows = (data[t] ?? []) as Array<Record<string, unknown>>;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order"]) q[m] = () => q;
      q.gte = (c: string, v: string) => ((rows = rows.filter((r) => String(r[c]) >= v)), q);
      q.in = (c: string, v: string[]) => ((rows = rows.filter((r) => v.includes(String(r[c])))), q);
      let filtered = false;
      const gte = q.gte as (c: string, v: string) => unknown, inn = q.in as (c: string, v: string[]) => unknown;
      q.gte = (c: string, v: string) => ((filtered = true), gte(c, v));
      q.in = (c: string, v: string[]) => ((filtered = true), inn(c, v));
      q.range = async (from: number) => (t === "engage_enrolments" && !filtered && (st.unfiltered += 1), st.fail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : rows, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: rows, error: null });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";

describe("engage stats", () => {
  // The fixture's activity is dated 2026-12-14; the 30-day window is measured from this clock, not the real one.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
  });
  afterAll(() => vi.useRealTimers());
  it("rolls up per flow, with names and connect rate", async () => {
    const j = await (await GET(new NextRequest("http://x/api?days=30"))).json();
    expect(j.byFlow[0]).toMatchObject({ name: "After the call", people: 1, calls: 1, stepsDone: 1, connectRate: 1 });
    expect(j.byRep[0]).toMatchObject({ key: "a", calls: 1 });
  });
  it("reads only the window's enrolments: new ones and older ones active in it, never every one ever made (review 2026-12-20)", async () => {
    data.engage_enrolments!.push({ id: "e3", flow_id: "f1", rep_id: "b", created_at: new Date().toISOString() });
    const j = await (await GET(new NextRequest("http://x/api?days=30"))).json();
    data.engage_enrolments!.pop();
    expect(j.byFlow[0]).toMatchObject({ people: 2, calls: 1 });
    expect(j.byRep.map((r: { key: string }) => r.key).sort()).toEqual(["a", "b"]);
    expect(st.unfiltered).toBe(0);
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

