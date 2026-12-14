import { describe, it, expect, vi } from "vitest";

/**
 * fetchLiveVisitors (review 2026-12-14): the visitors read dropped its error, so a failed read reached the monitor as
 * "no visitors" without reaching the guarded catch. A failed read now throws; only a pending migration reads empty.
 */
const st = vi.hoisted(() => ({ result: { data: null as unknown, error: null as null | { code?: string; message: string } } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lt", "order", "delete"]) q[m] = () => q;
      q.then = (r: (v: unknown) => unknown) => r(st.result);
      return q;
    },
  }),
}));
import { fetchLiveVisitors } from "../care";

describe("fetchLiveVisitors", () => {
  it("a failed read throws instead of 'no visitors'", async () => {
    st.result = { data: null, error: { code: "08006", message: "connection reset" } };
    await expect(fetchLiveVisitors("co1")).rejects.toBeTruthy();
  });
  it("a pending migration still reads as no visitors", async () => {
    st.result = { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.care_visitor_presence' in the schema cache" } };
    expect(await fetchLiveVisitors("co1")).toEqual([]);
  });
});
