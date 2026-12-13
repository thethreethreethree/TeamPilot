import { describe, it, expect } from "vitest";
import { MIN_SAMPLE, warningOutcomes } from "../warningOutcomes";

/** C-DEAL-28: each warning's win rate on closed deals, against deals that never carried it; small samples say nothing. */
const deal = (id: string, status: "won" | "lost") => ({ id, status });
const snap = (id: string, reasons: string[]) => ({ prospect_id: id, reasons });

describe("warningOutcomes", () => {
  it("splits closed deals by whether they ever carried each warning, any night", () => {
    // 6 deals carried gone_quiet (1 won); 6 never did (5 won). One deal carried it on a second night only.
    const closed = [...Array.from({ length: 6 }, (_, i) => deal(`q${i}`, i === 0 ? "won" : "lost")), ...Array.from({ length: 6 }, (_, i) => deal(`c${i}`, i < 5 ? "won" : "lost"))];
    const snaps = [...closed.map((d) => snap(d.id, [])), ...Array.from({ length: 6 }, (_, i) => snap(`q${i}`, ["gone_quiet"]))];
    const r = warningOutcomes(closed, snaps);
    expect(r).toMatchObject({ deals: 12, won: 6 });
    expect(r.rows).toEqual([{ reason: "gone_quiet", carried: 6, carriedWon: 1, others: 6, othersWon: 5, carriedRate: 1 / 6, othersRate: 5 / 6 }]);
  });
  it(`under ${MIN_SAMPLE} deals on a side the rate is null; deals the nightly record never saw are left out`, () => {
    const r = warningOutcomes([deal("a", "won"), deal("b", "lost"), deal("never", "lost")], [snap("a", ["no_pricing"]), snap("b", [])]);
    expect(r.deals).toBe(2);
    expect(r.rows).toEqual([{ reason: "no_pricing", carried: 1, carriedWon: 1, others: 1, othersWon: 0, carriedRate: null, othersRate: null }]);
  });
  it("no closed deal, no rows", () => {
    expect(warningOutcomes([], [])).toEqual({ deals: 0, won: 0, rows: [] });
  });
});
