import { describe, it, expect } from "vitest";
import { buildTrajectory } from "../trajectory";

/**
 * Cross-exam round 27. The compute-cron now writes a month's new snapshot before it clears the older one, and a failed
 * clear leaves both. The trajectory route reads newest first within a month, and buildTrajectory must keep that FIRST
 * row, so the month reads as the latest computation. No test held this: keeping the last row instead survived every
 * existing test.
 */
describe("buildTrajectory with two rows for one metric and month (newest first, as the route orders them)", () => {
  it("keeps the newest computation of the month, and compares it with the month before", () => {
    const t = buildTrajectory([
      { metric: "close_rate", layer: 1, value: 0.3, period: "2026-11", sampleSize: 10 },
      { metric: "close_rate", layer: 1, value: 0.5, period: "2026-12", sampleSize: 20 }, // newest computation
      { metric: "close_rate", layer: 1, value: 0.4, period: "2026-12", sampleSize: 18 }, // older row the clear missed
    ]);
    const m = t.metrics.find((x) => x.metric === "close_rate")!;
    expect(m.points).toEqual([
      { period: "2026-11", value: 0.3, sampleSize: 10 },
      { period: "2026-12", value: 0.5, sampleSize: 20 },
    ]);
    expect(m.latest).toBe(0.5);
    expect(m.previous).toBe(0.3);
  });
});
