import { describe, it, expect } from "vitest";
import { listensBefore } from "../adoption";
import { playWindows } from "../playReports";

/** Edges the review round 76 mutation run left untested: the switch-off instant itself, a start that can't be read, and
 *  a play window wholly inside another. */
describe("listensBefore (review round 76)", () => {
  it("a call that starts the instant its tracker was switched off wasn't listened to", () => {
    expect(listensBefore("2027-01-05T10:00:00Z", "2027-01-05T10:00:00Z")).toBe(false);
    expect(listensBefore("2027-01-05T10:00:00Z", "2027-01-05T09:59:59Z")).toBe(true);
  });
  it("a switched-off tracker doesn't claim a call whose start can't be read; one still on does", () => {
    expect(listensBefore("2027-01-05T10:00:00Z", null)).toBe(false);
    expect(listensBefore("2027-01-05T10:00:00Z", "not a time")).toBe(false);
    expect(listensBefore(null, null)).toBe(true);
  });
});

describe("playWindows (review round 76)", () => {
  it("a window inside an earlier, longer one keeps the longer end", () => {
    expect(playWindows([{ id: "long", from: 0, to: 100 }, { id: "inner", from: 10, to: 20 }, { id: "after", from: 90, to: 150 }])).toEqual([{ from: 0, to: 150, ids: ["long", "inner", "after"] }]);
    expect(playWindows([{ id: "long", from: 0, to: 100 }, { id: "inner", from: 10, to: 20 }, { id: "apart", from: 101, to: 150 }])).toEqual([
      { from: 0, to: 100, ids: ["long", "inner"] },
      { from: 101, to: 150, ids: ["apart"] },
    ]);
  });
});
