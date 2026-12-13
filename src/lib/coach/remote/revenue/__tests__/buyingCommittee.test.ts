import { describe, it, expect } from "vitest";
import { buyingCommittee, ENGAGED_DAYS } from "../buyingCommittee";

const TODAY = "2026-12-13";
const att = (on: number, of: number, last: string | null) => ({ on, of, last, marks: [] });

describe("buyingCommittee (C-DEAL-47)", () => {
  it("names which roles are covered, ignoring removed people", () => {
    const c = buyingCommittee([
      { id: "a", role: "decision_maker", rank: "vp" },
      { id: "b", role: "champion", rank: "manager" },
      { id: "x", role: "removed", rank: "c_level" },
    ], {}, TODAY);
    expect([c.decisionMaker, c.champion, c.senior, c.people]).toEqual([true, true, true, 2]);
    const none = buyingCommittee([{ id: "a", role: "user", rank: "individual" }], {}, TODAY);
    expect([none.decisionMaker, none.champion, none.senior]).toEqual([false, false, false]);
  });
  it("counts people on a call within the window", () => {
    const c = buyingCommittee([{ id: "a", role: "user", rank: "unknown" }, { id: "b", role: "user", rank: "unknown" }],
      { a: att(1, 3, "2026-12-01T10:00:00Z"), b: att(1, 3, "2026-10-01T10:00:00Z") }, TODAY);
    expect(c.engaged).toBe(1);
    expect(ENGAGED_DAYS).toBe(30);
  });
  it("single-threaded: two or more calls and only one person ever on them", () => {
    const people = [{ id: "a", role: "champion", rank: "manager" }, { id: "b", role: "user", rank: "unknown" }];
    expect(buyingCommittee(people, { a: att(2, 2, "2026-12-01T10:00:00Z"), b: att(0, 2, null) }, TODAY).singleThreaded).toBe(true);
    expect(buyingCommittee(people, { a: att(1, 2, "2026-12-01T10:00:00Z"), b: att(1, 2, "2026-12-02T10:00:00Z") }, TODAY).singleThreaded).toBe(false);
    // One call is too few to judge; attendance not read raises nothing and says nothing about engagement.
    expect(buyingCommittee(people, { a: att(1, 1, "2026-12-01T10:00:00Z"), b: att(0, 1, null) }, TODAY).singleThreaded).toBe(false);
    const unread = buyingCommittee(people, null, TODAY);
    expect([unread.singleThreaded, unread.engaged]).toEqual([false, null]);
  });
});
