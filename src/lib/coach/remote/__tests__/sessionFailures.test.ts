import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * recordSessionFailure (0275). One row per call and reason, so the drain re-running does not stack duplicates; but a
 * call coached since that row gets the repeat as a new row (supervisor 2026-12-21), so its stage and the skipped-calls
 * report see the failure came after the coaching.
 */
vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({
  existing: [] as Array<{ id: number; created_at: string }>,
  events: { data: [] as Array<{ created_at: string }>, error: null as { message: string } | null },
  inserted: [] as Record<string, unknown>[],
  eventEqs: [] as [string, unknown][],
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "maybeSingle"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => {
        if (table === "events") st.eventEqs.push([c, v]);
        return b;
      };
      b.insert = async (row: Record<string, unknown>) => {
        st.inserted.push(row);
        return { error: null };
      };
      b.then = (res: (v: unknown) => unknown) =>
        res(table === "session_failures" ? { data: st.existing, error: null } : table === "events" ? st.events : { data: null, error: null });
      return b;
    },
  }),
}));

import { recordSessionFailure } from "@/lib/coach/remote/session/failures";

const rec = () => recordSessionFailure({ sessionId: "s1", companyId: "co1", context: "phone", reason: "AI_UNAVAILABLE" });

beforeEach(() => {
  st.existing = [];
  st.events = { data: [], error: null };
  st.inserted = [];
  st.eventEqs = [];
});

describe("recordSessionFailure", () => {
  it("records a first failure", async () => {
    await rec();
    expect(st.inserted).toHaveLength(1);
    expect(st.inserted[0]).toMatchObject({ session_id: "s1", company_id: "co1", reason_code: "AI_UNAVAILABLE" });
  });
  it("a repeat with no coaching since is not stacked", async () => {
    st.existing = [{ id: 1, created_at: "2026-12-20T10:00:00Z" }];
    await rec();
    st.events = { data: [{ created_at: "2026-12-20T09:00:00Z" }], error: null };
    await rec();
    expect(st.inserted).toEqual([]);
  });
  it("a repeat after the call was coached is a new failure (supervisor 2026-12-21)", async () => {
    st.existing = [{ id: 1, created_at: "2026-12-20T10:00:00Z" }];
    st.events = { data: [{ created_at: "2026-12-20T11:00:00Z" }], error: null };
    await rec();
    expect(st.inserted).toHaveLength(1);
    expect(st.eventEqs).toEqual(expect.arrayContaining([["company_id", "co1"], ["kind", "coach.dissect_generated"], ["subject", "sales_session:s1"]]));
  });
  it("a coaching read that fails records the repeat rather than hide it", async () => {
    st.existing = [{ id: 1, created_at: "2026-12-20T10:00:00Z" }];
    st.events = { data: [], error: { message: "boom" } };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await rec();
    expect(st.inserted).toHaveLength(1);
    err.mockRestore();
  });
  it("a door call is never recorded", async () => {
    await recordSessionFailure({ sessionId: "s1", companyId: "co1", context: "in_person", reason: "AI_UNAVAILABLE" });
    expect(st.inserted).toEqual([]);
  });
});
