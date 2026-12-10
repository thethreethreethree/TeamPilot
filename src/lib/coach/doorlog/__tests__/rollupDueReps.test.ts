import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * rollupDueReps — the per-minute cron's cost gate (2026-12-10). Pinned: a rep whose newest summary is newer than
 * their newest pitch is skipped even when that summary sits past the first 1000 summary rows (the read is paged);
 * a failed summaries read rolls nobody up (an unknown summary is not "never summarised", which re-ran 4 LLM calls
 * for every candidate every minute).
 */
const st = vi.hoisted(() => ({
  pitches: [] as Array<{ rep_id: string; company_id: string; updated_at: string }>,
  summaries: [] as Array<{ rep_id: string; generated_at: string }>,
  failSummaries: false,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      let rangeFrom = 0;
      let reps: Set<string> | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "limit", "order"]) q[m] = () => q;
      q.in = (_c: string, v: string[]) => {
        reps = new Set(v);
        return q;
      };
      q.range = (f: number) => {
        rangeFrom = f;
        return q;
      };
      q.maybeSingle = async () => ({ data: null });
      q.then = (res: (v: unknown) => unknown) => {
        if (t === "pitches") return res({ data: st.pitches, error: null });
        if (t === "rep_pattern_summaries") {
          if (st.failSummaries) return res({ data: null, error: { message: "boom" } });
          const rows = st.summaries.filter((s) => !reps || reps.has(s.rep_id));
          return res({ data: rows.slice(rangeFrom, rangeFrom + 1000), error: null });
        }
        return res({ data: [], count: 0, error: null });
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/doorlog/rollup", () => ({
  ROLLUP_PROMPT_VERSION: "v1",
  generateRepPatternRollup: vi.fn(async () => ({ headline: "h", patternsGood: [], patternsBad: [], trend: null, model: "m" })),
}));
vi.mock("@/lib/data/doorlog", () => ({ upsertRepPatternSummary: vi.fn(async () => {}) }));

import { rollupDueReps } from "../rollupWorker";
import { generateRepPatternRollup } from "@/lib/coach/doorlog/rollup";

beforeEach(() => {
  vi.clearAllMocks();
  st.pitches = [{ rep_id: "rep1", company_id: "co1", updated_at: "2026-12-10T01:00:00Z" }];
  st.summaries = [];
  st.failSummaries = false;
});

describe("rollupDueReps", () => {
  it("a rep summarised after their last pitch is skipped, even when that summary is past row 1000", async () => {
    st.summaries = [
      ...Array.from({ length: 1200 }, () => ({ rep_id: "rep1", generated_at: "2026-11-01T00:00:00Z" })),
      { rep_id: "rep1", generated_at: "2026-12-10T02:00:00Z" },
    ];
    expect(await rollupDueReps("2026-12-10")).toBe(0);
    expect(generateRepPatternRollup).not.toHaveBeenCalled();
  });
  it("a failed summaries read rolls nobody up (no LLM call)", async () => {
    st.failSummaries = true;
    expect(await rollupDueReps("2026-12-10")).toBe(0);
    expect(generateRepPatternRollup).not.toHaveBeenCalled();
  });
});
