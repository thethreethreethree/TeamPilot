import { describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/**
 * The leadership readouts and pattern detectors read a whole window. PostgREST stops one response at 1000
 * rows (supabase/config.toml max_rows), so the old `.limit(5000)` reads silently counted only the first 1000.
 * They now page with a stable order: a window of 1003 checks is counted as 1003, and a failed later page fails
 * the readout instead of returning a partial count.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { fetchCoachRubricReadout } from "../care";

function pages(...results: unknown[]) {
  let i = 0;
  return () => results[Math.min(i++, results.length - 1)];
}

describe("care readouts read past 1000 rows", () => {
  it("counts every durability check in the window, across pages", async () => {
    const first = Array.from({ length: 1000 }, (_, k) => ({ conversation_id: `C${k}`, outcome: "held" }));
    const second = [
      { conversation_id: "C1000", outcome: "held" },
      { conversation_id: "C1001", outcome: "reopened" },
      { conversation_id: "C1002", outcome: "inconclusive" },
    ];
    const calls: Array<[string, unknown[]]> = [];
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient(
        {
          support_durability_checks: pages({ data: first, error: null }, { data: second, error: null }),
          support_messages: { data: [], error: null },
        },
        calls
      ) as never
    );
    const out = (await fetchCoachRubricReadout({ companyId: "co1" })) as {
      cohorts: Record<"v6" | "v5" | "ungraded", Record<string, number | null>>;
    };
    expect(out.cohorts.ungraded).toMatchObject({
      conversationCount: 1003,
      durabilityHeld: 1001,
      durabilityReopened: 1,
      durabilityInconclusive: 1,
    });
    expect(calls.some(([m, a]) => m === "range" && a[0] === 1000)).toBe(true);
    expect(calls.some(([m, a]) => m === "order" && a[0] === "id")).toBe(true);
  });

  it("fails the readout when a later page fails, instead of a partial count", async () => {
    const first = Array.from({ length: 1000 }, (_, k) => ({ conversation_id: `C${k}`, outcome: "held" }));
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient(
        {
          support_durability_checks: pages(
            { data: first, error: null },
            { data: null, error: { message: "connection reset" } }
          ),
        },
        []
      ) as never
    );
    await expect(fetchCoachRubricReadout({ companyId: "co1" })).rejects.toThrow(/connection reset/);
  });
});
