import { describe, it, expect, vi } from "vitest";

// The due durability queue read every due check in one request, which stops at 1000: a backlog past it dropped the
// newest due checks off the review queue (2026-12-16). It now pages to the end.
const ROWS = Array.from({ length: 1005 }, (_, i) => ({ id: `d${String(i).padStart(4, "0")}`, conversation_id: `c${i}`, company_id: "co1", scheduled_for: "2026-12-01T00:00:00Z", checked_at: null }));
function client() {
  return {
    from: () => {
      let lo = 0;
      let hi = 0;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "lte", "order"]) q[m] = () => q;
      q.range = (f: number, t: number) => ((lo = f), (hi = t), q);
      q.then = (ok: (v: unknown) => unknown) => ok({ data: ROWS.slice(lo, hi + 1), error: null });
      return q;
    },
  };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));

import { listDueDurabilityChecks } from "../care";

describe("listDueDurabilityChecks — a backlog past 1000", () => {
  it("returns every due check, not the first thousand", async () => {
    expect(await listDueDurabilityChecks("co1")).toHaveLength(1005);
  });
});
