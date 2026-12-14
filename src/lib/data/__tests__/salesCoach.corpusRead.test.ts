import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * getCurrentSalesCorpus (review 2026-12-14): ONLY a missing `kind` column may fall back to the unfiltered legacy read.
 * Any other error used to take it too, handing product text to the engines as methodology.
 */
let results: Array<{ data: unknown; error: { message: string; code?: string } | null }> = [];
const kindFilters: string[] = [];
function client() {
  const q: Record<string, unknown> = {};
  for (const m of ["from", "select", "order", "limit"]) q[m] = () => q;
  q.eq = (c: string, v: string) => (c === "kind" && kindFilters.push(v), q);
  q.maybeSingle = async () => results.shift() ?? { data: null, error: null };
  return q;
}
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client() }));

import { getCurrentSalesCorpus } from "../salesCoach";

beforeEach(() => {
  results = [];
  kindFilters.length = 0;
});

describe("getCurrentSalesCorpus", () => {
  it("a transient error THROWS — it never takes the unfiltered fallback", async () => {
    results = [
      { data: null, error: { message: "connection reset" } },
      { data: { content: "PRODUCT TEXT", created_at: "2026-12-01", created_by: null }, error: null },
    ];
    await expect(getCurrentSalesCorpus("co1")).rejects.toThrow(/methodology corpus/);
  });
  it("a missing kind column still falls back to the legacy methodology read", async () => {
    results = [
      { data: null, error: { message: 'column "kind" does not exist', code: "42703" } },
      { data: { content: "LEGACY METHOD", created_at: "2026-12-01", created_by: null }, error: null },
    ];
    const c = await getCurrentSalesCorpus("co1");
    expect(c?.content).toBe("LEGACY METHOD");
  });
  it("a healthy read returns the methodology row", async () => {
    results = [{ data: { content: "METHOD", created_at: "2026-12-01", created_by: null }, error: null }];
    expect((await getCurrentSalesCorpus("co1"))?.content).toBe("METHOD");
    expect(kindFilters).toEqual(["methodology"]);
  });
});
