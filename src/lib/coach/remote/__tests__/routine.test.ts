import { describe, it, expect } from "vitest";
import { FOCUS_TOP, focusDeals, repRoutineSteps, routineProgress, routineSteps } from "../routine";

describe("routineSteps", () => {
  it("a waiting item is a to-do with its count; zero is done; an unread count is unknown, never done", () => {
    const s = routineSteps({ feedback: 2, disputes: 0, unscored: null, practice: 1 });
    expect(s.map((x) => [x.key, x.state])).toEqual([["feedback", "todo"], ["disputes", "done"], ["unscored", "unknown"], ["practice", "todo"]]);
    expect(s[0]!.detail).toBe("2 reps are waiting for your feedback on a call.");
    expect(s[3]!.detail).toBe("1 assigned practice is past due.");
    expect(s[2]!.detail).toBe("Couldn't check right now.");
    expect(routineProgress(s)).toEqual({ done: 1, checked: 3 });
  });
});

describe("routineSteps — a call being scored now (pre-Zoom review 2026-12-01)", () => {
  it("nothing in the backlog but a call that just ended: 'being scored now', never 'Every call is scored'", () => {
    const s = routineSteps({ feedback: 0, disputes: 0, unscored: 0, practice: 0 }, { scoringNow: 1 });
    const u = s.find((x) => x.key === "unscored")!;
    expect(u.state).toBe("todo");
    expect(u.detail).toBe("1 call is being scored now — check back in a few minutes.");
  });
  it("with nothing being scored, done stays done", () => {
    expect(routineSteps({ feedback: 0, disputes: 0, unscored: 0, practice: 0 }).find((x) => x.key === "unscored")!.detail).toBe("Every call is scored.");
  });
});

describe("repRoutineSteps", () => {
  it("counts the rep's own to-dos, links the newest call, and never ticks a part that didn't load", () => {
    const s = repRoutineSteps({ practice: 0, answers: 2, waiting: 1, notes: null, answersHref: "/dashboard/remote-sales/calls/s9" });
    expect(s.map((x) => [x.key, x.state])).toEqual([["practice", "done"], ["answers", "todo"], ["notes", "unknown"]]);
    expect(s[1]!.detail).toBe("2 answers from your manager to read. 1 request is still waiting.");
    expect(s[1]!.href).toBe("/dashboard/remote-sales/calls/s9");
    expect(s[2]!.detail).toBe("Couldn't check right now.");
    expect(s[2]!.href).toBe("/dashboard/remote-sales/recordings"); // the calls list (founder edits 2026-12-01)
    expect(routineProgress(s)).toEqual({ done: 1, checked: 2 });
  });
  it("wording for one call without a note, and all clear", () => {
    expect(repRoutineSteps({ practice: 1, answers: 0, waiting: 0, notes: 1 }).map((x) => x.detail)).toEqual([
      "1 practice is still due.",
      "No new answers to read.",
      "1 call in the last 7 days has no note from you.",
    ]);
  });
});

describe("focusDeals (C-DEAL-76)", () => {
  const TODAY = "2026-11-23";
  const d = (id: string, amount: number | null, over: Record<string, unknown> = {}) => ({
    id, name: id, repId: "r1", status: "open" as const, amount, nextCallDate: null, lastCallAt: "2026-11-20T15:00:00Z",
    createdAt: "2026-11-01T00:00:00Z", nextTodo: { due: "2026-11-20" }, ...over,
  });
  it("only at-risk open deals, biggest first, the top named; data gaps are not listed as reasons", () => {
    const f = focusDeals([d("a", 100), d("b", 900), d("c", null), d("e", 400), d("w", 5000, { status: "won" }), d("ok", 7000, { nextCallDate: "2026-11-25", nextTodo: { due: "2026-12-01" } })], TODAY);
    expect(f.count).toBe(4);
    expect(f.amount).toBe(1400);
    expect(f.top.map((x) => x.id)).toEqual(["b", "e", "a"]);
    expect(f.top).toHaveLength(FOCUS_TOP);
    expect(f.top.flatMap((x) => x.reasons)).not.toContain("no_amount");
  });
  it("nothing at risk is a zero, not an empty failure", () => {
    expect(focusDeals([], TODAY)).toEqual({ count: 0, amount: 0, top: [] });
  });
});
