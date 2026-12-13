import { describe, it, expect } from "vitest";
import { dealAttendance } from "../dealAttendance";

/** C-DEAL-73: a mark per deal call, oldest first, for each contact on the deal. */
describe("dealAttendance", () => {
  const calls = [
    { id: "s2", startedAt: "2026-11-10T10:00:00Z" },
    { id: "s1", startedAt: "2026-11-01T10:00:00Z" },
    { id: "s3", startedAt: "2026-11-20T10:00:00Z" },
  ];
  it("marks the calls each person was linked to, oldest first, with the count and the last one", () => {
    const a = dealAttendance(["dana", "lee"], calls, [{ contactId: "dana", sessionId: "s1" }, { contactId: "dana", sessionId: "s2" }, { contactId: "x", sessionId: "s3" }]);
    expect(a.dana).toMatchObject({ on: 2, of: 3, last: "2026-11-10T10:00:00Z" });
    expect(a.dana?.marks.map((m) => [m.sessionId, m.on])).toEqual([["s1", true], ["s2", true], ["s3", false]]);
    expect(a.lee).toMatchObject({ on: 0, of: 3, last: null });
    expect(a.x).toBeUndefined();
  });
  it("a link to a call the reader can't see doesn't count", () => {
    expect(dealAttendance(["dana"], calls, [{ contactId: "dana", sessionId: "hidden" }]).dana?.on).toBe(0);
  });
});
