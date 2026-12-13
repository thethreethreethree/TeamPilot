import { describe, expect, it } from "vitest";
import { bestTimes, MIN_CALLS, slotOf, slotWords } from "../bestTime";

describe("slotOf (C-ENG-21)", () => {
  it("places a moment by day and band in the company's zone", () => {
    // 2026-12-14 is a Monday. 15:30 UTC is 10:30 in New York (8–11am band).
    expect(slotOf("2026-12-14T15:30:00Z", "America/New_York")).toEqual({ day: 0, band: 0 });
    // 03:00 UTC Tuesday is 22:00 Monday in New York: outside 8am–8pm.
    expect(slotOf("2026-12-15T03:00:00Z", "America/New_York")).toEqual({ day: 0, band: null });
    expect(slotOf("2026-12-19T13:00:00Z", "UTC")).toEqual({ day: 5, band: 1 });
  });
  it("an unknown zone falls back to UTC; a bad moment is null", () => {
    expect(slotOf("2026-12-14T09:00:00Z", "Not/AZone")).toEqual({ day: 0, band: 0 });
    expect(slotOf("nope", "UTC")).toBeNull();
  });
});

describe("bestTimes (C-ENG-21)", () => {
  const at = (iso: string, outcome: string, n: number) => Array.from({ length: n }, () => ({ at: iso, outcome }));
  it("connect rate per slot from known outcomes; recommends only slots with enough calls", () => {
    const calls = [
      ...at("2026-12-14T09:30:00Z", "follow_up", 4), ...at("2026-12-14T09:30:00Z", "no_voicemail", 1), // Mon 8–11: 4/5
      ...at("2026-12-16T15:00:00Z", "meeting_booked", 3), ...at("2026-12-16T15:00:00Z", "busy", 3), // Wed 2–5: 3/6
      ...at("2026-12-17T12:00:00Z", "follow_up", 2), // Thu 11–2: 2/2 but too few
      ...at("2026-12-17T21:00:00Z", "follow_up", 1), // outside
      ...at("2026-12-17T12:00:00Z", "made_up", 9), // unknown outcome: ignored
    ];
    const r = bestTimes(calls, "UTC");
    expect(r.calls).toBe(14);
    expect(r.outside).toBe(1);
    expect(r.best.map(slotWords)).toEqual(["Mon 8–11am", "Wed 2–5pm"]);
    expect(r.best[0]).toMatchObject({ calls: 5, connected: 4, rate: 0.8 });
    expect(r.cells.find((c) => c.day === 3 && c.band === 1)).toMatchObject({ calls: 2, connected: 2, rate: 1 });
    expect(r.cells).toHaveLength(28);
  });
  it("nothing is recommended below the minimum or with no connections", () => {
    expect(bestTimes(at("2026-12-14T09:30:00Z", "follow_up", MIN_CALLS - 1), "UTC").best).toEqual([]);
    expect(bestTimes(at("2026-12-14T09:30:00Z", "busy", 10), "UTC").best).toEqual([]);
  });
});
