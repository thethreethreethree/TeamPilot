import { describe, it, expect } from "vitest";
import { bucketActivity, emptyWeeks, heatScale, recentTouches, weekOf, weekWords } from "../dealActivity";

/** C-DEAL-06: per-week counts. Pinned: week 0 is the last 7 days; the future and the window's far side don't count;
 *  emails and messages share a slot; only asked-for deals appear; a deal with nothing is absent (the board fills it). */
const now = Date.parse("2026-12-13T12:00:00Z");
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();

describe("dealActivity", () => {
  it("weekOf: 0 for the last 7 days, 7 for the oldest, null beyond or in the future", () => {
    expect(weekOf(ago(0), now)).toBe(0);
    expect(weekOf(ago(6.9), now)).toBe(0);
    expect(weekOf(ago(7), now)).toBe(1);
    expect(weekOf(ago(55), now)).toBe(7);
    expect(weekOf(ago(56), now)).toBeNull();
    expect(weekOf(ago(-1), now)).toBeNull();
    expect(weekOf("not a date", now)).toBeNull();
  });
  it("buckets calls, emails/messages and meetings per deal", () => {
    const a = bucketActivity(
      ["d1", "d2", "d3"],
      [{ prospectId: "d1", startedAt: ago(1) }, { prospectId: "d1", startedAt: ago(2) }, { prospectId: "dX", startedAt: ago(1) }],
      [{ prospectId: "d1", kind: "email_sent", occurredAt: ago(8) }, { prospectId: "d1", kind: "message_received", occurredAt: ago(9) }, { prospectId: "d2", kind: "meeting_held", occurredAt: ago(20) }, { prospectId: "d2", kind: "email_received", occurredAt: ago(90) }],
      now,
    );
    expect(Object.keys(a).sort()).toEqual(["d1", "d2"]);
    expect(a.d1![0]).toEqual({ calls: 2, emails: 0, meetings: 0 });
    expect(a.d1![1]).toEqual({ calls: 0, emails: 2, meetings: 0 });
    expect(a.d2![2]).toEqual({ calls: 0, emails: 0, meetings: 1 });
    expect(a.d2!.reduce((n, w) => n + w.emails, 0)).toBe(0);
  });
  it("says each week in words", () => {
    expect(weekWords({ calls: 1, emails: 2, meetings: 0 }, 0)).toBe("Last 7 days: 1 call, 2 emails or messages");
    expect(weekWords(emptyWeeks()[3]!, 3)).toBe("21 to 28 days ago: nothing");
  });
});

describe("heat (C-DEAL-65)", () => {
  it("recent touches count the last 4 weeks only; nothing loaded is 0", () => {
    const a = emptyWeeks();
    a[0]!.calls = 2; a[3]!.emails = 1; a[4]!.meetings = 5;
    expect(recentTouches(a)).toBe(3);
    expect(recentTouches(undefined)).toBe(0);
  });
  it("levels are relative: nothing is 0, the top quarter above the middle is 3, equals share a level", () => {
    const h = heatScale([0, 1, 2, 3, 9]);
    expect([0, 1, 2, 3, 9].map(h)).toEqual([0, 1, 1, 2, 3]);
    const same = heatScale([4, 4, 4, 4]);
    expect(same(4)).toBe(1);
    expect(heatScale([])(5)).toBe(1);
  });
});
