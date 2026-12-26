import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/skipped-calls (Phase 15a; Gong F5.9). Pins: managers only; 7/30/90 days; read through the
 * caller's client (a call they can't see isn't listed); a scored call isn't listed; a failed read is a 500, never "none".
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const st = vi.hoisted(() => ({ manager: true, failSessions: false }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn(async () => ({ ok: true, members: null })) }));
const adminEqs = vi.hoisted(() => [] as Array<[string, unknown]>);
vi.mock("@/lib/supabase/admin", () => ({
  // Score existence is read with the service role, company-pinned (review 2026-11-30: score visibility hid it).
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.order = () => b;
      b.eq = (c: string, v: unknown) => (adminEqs.push([c, v]), b);
      b.in = () => b;
      b.range = async () => ({ data: [{ id: "p1", session_id: "b" }], error: null });
      return b;
    },
  }),
}));
const DATA: Record<string, unknown[]> = {
  session_failures: [
    { id: 1, session_id: "a", reason_code: "NO_SPEECH", created_at: "2026-11-29T10:00:00Z" },
    { id: 2, session_id: "b", reason_code: "NO_AUDIO", created_at: "2026-11-29T10:00:00Z" },
    { id: 3, session_id: "hidden", reason_code: "NO_AUDIO", created_at: "2026-11-29T10:00:00Z" },
  ],
  coaching_sessions: [
    { id: "a", agent_id: "r1", started_at: "2026-11-29T09:00:00Z", client_label: "Lead", status: "ended" },
    { id: "b", agent_id: "r1", started_at: "2026-11-29T09:00:00Z", client_label: null, status: "ended" },
  ],
  profiles: [{ id: "r1", full_name: "Rae" }],
};
const client = {
  from: (t: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "order"]) b[m] = () => b;
    b.in = () => (t === "profiles" ? Promise.resolve({ data: DATA.profiles, error: null }) : b);
    b.range = async (f: number, to: number) => (t === "coaching_sessions" && st.failSessions ? { data: null, error: { message: "boom" } } : { data: (DATA[t] ?? []).slice(f, to + 1), error: null });
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET } from "../route";
const get = (q = "") => GET(new Request(`http://x/api/coach/remote/skipped-calls${q}`) as never);

beforeEach(() => {
  st.manager = true;
  st.failSessions = false;
});

describe("calls not processed", () => {
  it("lists the unprocessed calls the manager can see; a scored one and an unseen one are left out", async () => {
    const j = await (await get()).json();
    expect(j.calls).toEqual([{ sessionId: "a", repId: "r1", repName: "Rae", startedAt: "2026-11-29T09:00:00Z", label: "Lead", reason: "No speech heard", kind: "failed" }]);
    expect(j.byReason).toEqual([{ reason: "No speech heard", kind: "failed", count: 1 }]);
    expect(adminEqs).toContainEqual(["company_id", "co1"]);
  });
  it("managers only; a period of 7, 30 or 90 days", async () => {
    expect((await get("?days=12")).status).toBe(400);
    st.manager = false;
    expect((await get()).status).toBe(403);
  });
  it("a failed read is a 500", async () => {
    st.failSessions = true;
    expect((await get()).status).toBe(500);
  });
});
