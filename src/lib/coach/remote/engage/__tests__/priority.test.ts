import { describe, it, expect } from "vitest";
import { groupByDeal, priorityReasons, rankSteps } from "../priority";

/** C-ENG-11: replied-recently first (newest first), then the bigger deal, then the longest overdue; ties keep the order;
 *  a reply older than 7 days or in the future is no signal; each step says why. */
const now = Date.parse("2026-12-13T12:00:00Z");
const ago = (d: number) => new Date(now - d * 86_400_000).toISOString();
const s = (id: string, o: Record<string, unknown> = {}) => ({ enrolmentId: id, dueAt: ago(0.1), overdue: true, dealAmount: null as number | null, dealLastReplyAt: null as string | null, ...o });

describe("rankSteps", () => {
  it("replied recently, then amount, then overdue; ties keep their order", () => {
    const items = [
      s("small-late", { dealAmount: 1000, dueAt: ago(5) }),
      s("big", { dealAmount: 50_000 }),
      s("old-reply", { dealAmount: 90_000, dealLastReplyAt: ago(9) }),
      s("replied-2d", { dealLastReplyAt: ago(2) }),
      s("replied-today", { dealAmount: 10, dealLastReplyAt: ago(0.2) }),
      s("none-a"),
      s("none-b"),
      s("future-reply", { dealLastReplyAt: ago(-1) }),
      s("none-late", { dueAt: ago(3) }),
    ];
    expect(rankSteps(items, now).map((i) => i.enrolmentId)).toEqual(["replied-today", "replied-2d", "old-reply", "big", "small-late", "none-late", "none-a", "none-b", "future-reply"]);
    expect(items[0]!.enrolmentId).toBe("small-late"); // the input is not changed
  });
  it("says why", () => {
    const m = (n: number) => n.toLocaleString("en-US");
    expect(priorityReasons(s("x", { dealAmount: 25_000, dealLastReplyAt: ago(1), dueAt: ago(3) }), now, m)).toEqual(["They replied 1 day ago", "Deal 25,000", "3 days overdue"]);
    expect(priorityReasons(s("y", { dealLastReplyAt: ago(0.5), overdue: false, dueAt: ago(-1) }), now, m)).toEqual(["They replied today"]);
    expect(priorityReasons(s("z", { dealLastReplyAt: ago(20), overdue: false }), now, m)).toEqual([]);
  });
});

describe("groupByDeal (C-ENG-10)", () => {
  it("groups by deal, each in due order, groups by their soonest step, no time last", () => {
    const g = groupByDeal([
      { id: 1, prospectId: "a", dealName: "Acme", dueAt: "2026-12-10T10:00:00Z" },
      { id: 2, prospectId: "b", dealName: "Bolt", dueAt: "2026-12-09T10:00:00Z" },
      { id: 3, prospectId: "a", dealName: "Acme", dueAt: "2026-12-08T10:00:00Z" },
      { id: 4, prospectId: "c", dealName: "Cora", dueAt: null },
    ]);
    expect(g.map((x) => [x.prospectId, x.steps.map((s) => s.id)])).toEqual([["a", [3, 1]], ["b", [2]], ["c", [4]]]);
  });
});
