import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * R17a: the deal's nightly warning record, read through the caller's client, pinned to the deal, the last 90 days of
 * the company's own calendar, newest first. A failed read (snapshots or the time zone) is a 500, never an empty history.
 */
const st = vi.hoisted(() => ({ rows: [] as unknown[], calls: [] as unknown[][], snapErr: null as unknown, coErr: null as unknown, tz: "UTC" as string | null, scoped: true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
const db = {
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "order"]) q[m] = (...a: unknown[]) => (st.calls.push([t, m, ...a]), q);
    q.maybeSingle = async () => ({ data: { timezone: st.tz }, error: st.coErr });
    q.limit = async (n: number) => (st.calls.push([t, "limit", n]), { data: st.rows, error: st.snapErr });
    return q;
  },
};
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the service role must not be used"); } }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => db }));
import { GET } from "../route";
const PID = "11111111-1111-4111-8111-111111111111";
const get = (pid = PID) => GET(new NextRequest(`http://x/api/coach/remote/prospects/${pid}/warning-history`), { params: Promise.resolve({ pid }) });
beforeEach(() => {
  Object.assign(st, { rows: [], calls: [], snapErr: null, coErr: null, tz: "UTC" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-06T03:00:00Z"));
});

describe("warning-history route", () => {
  it("allowed: returns the deal's days, newest first, from the last 90 days of the company's calendar", async () => {
    st.rows = [{ day: "2026-12-05", reasons: ["gone_quiet"] }, { day: "2026-12-04", reasons: null }];
    const j = await (await get()).json();
    expect(j).toEqual({ today: "2026-12-06", days: [{ day: "2026-12-05", reasons: ["gone_quiet"] }, { day: "2026-12-04", reasons: [] }] });
    expect(st.calls).toContainEqual(["deal_warning_snapshots", "eq", "prospect_id", PID]);
    expect(st.calls).toContainEqual(["deal_warning_snapshots", "gte", "day", "2026-09-07"]);
    expect(st.calls).toContainEqual(["deal_warning_snapshots", "order", "day", { ascending: false }]);
    expect(st.calls).toContainEqual(["deal_warning_snapshots", "limit", 91]);
  });
  it("today is the company's own day, as the nightly job dates it", async () => {
    st.tz = "America/Los_Angeles"; // 03:00 UTC on the 6th is still the 5th there
    expect((await (await get()).json()).today).toBe("2026-12-05");
  });
  it("refused: a bad deal id, a failed snapshot read, and a failed time-zone read — never an empty history", async () => {
    expect((await get("nope")).status).toBe(404);
    st.snapErr = { message: "boom" };
    const r = await get();
    expect(r.status).toBe(500);
    expect((await r.json()).days).toBeUndefined();
    st.snapErr = null;
    st.coErr = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
});
