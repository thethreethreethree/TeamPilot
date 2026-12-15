// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TrackerAdoption } from "../TrackerAdoption";

/**
 * A week bar is labeled with the day the week starts (audit 2026-12-15). That day is a calendar day; read as midnight
 * UTC it showed the day before for a viewer west of UTC, so a Monday week read as Sunday.
 */
const savedTz = process.env.TZ;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  process.env.TZ = savedTz;
});

describe("TrackerAdoption week labels", () => {
  it("a week starting Monday Dec 7 reads Dec 7 in New York", async () => {
    process.env.TZ = "America/New_York";
    const weeks = [
      { weekStart: "2026-11-30", calls: 2, said: 1, rate: 0.5 },
      { weekStart: "2026-12-07", calls: 4, said: 2, rate: 0.5 },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ calls: 6, said: 3, rate: 0.5, since: "2026-11-20T15:00:00Z", days: 90, reps: [], weeks, awaitingAnalysis: 0, goal: null, goalStatus: null, canSetGoal: false }) })));
    render(<TrackerAdoption trackerId="t1" />);
    expect(await screen.findByTitle(/^Week of Dec 7:/)).toBeTruthy();
    expect(screen.queryByTitle(/^Week of Dec 6:/)).toBeNull();
    expect(screen.getByTitle(/^Week of Nov 30:/)).toBeTruthy();
  });
});
