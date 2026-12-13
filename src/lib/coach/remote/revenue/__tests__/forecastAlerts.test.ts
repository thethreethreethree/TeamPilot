import { describe, it, expect } from "vitest";
import { forecastAlerts, MIN_DAY } from "../forecastAlerts";
import type { FDeal } from "../forecast";

/** C-FCST-23: alerts are the board's own numbers crossing a plain line. 2026-Q4 runs 92 days; 2026-11-27 is day 58. */
const deals: FDeal[] = [
  { id: "w", repId: "me", status: "won", amount: 1000, closedAt: "2026-10-20T00:00:00Z" },
  { id: "o", repId: "me", status: "open", amount: 900, closeDate: "2026-12-15" },
  { id: "x", repId: "me", status: "open", amount: 5000, closeDate: "2026-12-16" },
  { id: "r", repId: "me", status: "open", amount: 200, closeDate: "2026-11-01", dealType: "renewal" },
];
const base = { deals, categories: { x: "omitted" }, period: "2026-Q4", people: ["me"] };

describe("forecastAlerts", () => {
  it("behind pace, pipeline short (Omitted left out) and an overdue renewal, each with its numbers", () => {
    const a = forecastAlerts({ ...base, today: "2026-11-27", targetOf: () => 10_000 });
    expect(a.map((x) => x.kind)).toEqual(["behind_pace", "pipeline_short", "renewals_overdue"]);
    const pace = a[0] as { behind: number; expected: number };
    expect(Math.round(pace.expected)).toBe(Math.round((10_000 * 58) / 92));
    expect(Math.round(pace.behind)).toBe(Math.round((10_000 * 58) / 92) - 1000);
    // Open closing = 900 + 200 (Omitted 5000 out); 9000 still needed.
    expect(a[1]).toEqual({ kind: "pipeline_short", userId: "me", remaining: 9000, open: 1100, needed: 7900 });
    expect(a[2]).toEqual({ kind: "renewals_overdue", count: 1 });
  });
  it("no target: no pace or pipeline alert; on pace and covered: none; before day 14: no pace alert", () => {
    expect(forecastAlerts({ ...base, today: "2026-11-27", targetOf: () => null }).map((x) => x.kind)).toEqual(["renewals_overdue"]);
    expect(forecastAlerts({ ...base, deals: deals.slice(0, 2), today: "2026-10-05", targetOf: () => 1500 })).toEqual([]);
    const early = forecastAlerts({ ...base, deals: deals.slice(0, 2), today: `2026-10-${String(MIN_DAY - 1).padStart(2, "0")}`, targetOf: () => 100_000 });
    expect(early.map((x) => x.kind)).toEqual(["pipeline_short"]);
  });
  it("within 5% of the line is not behind", () => {
    // Day 58 line at 1000 target ≈ 630; won 1000 → ahead. Target 1700 → line ≈ 1072, behind 72 < 85 (5%).
    expect(forecastAlerts({ ...base, deals: deals.slice(0, 1), today: "2026-11-27", targetOf: () => 1700 }).some((x) => x.kind === "behind_pace")).toBe(false);
  });
});
