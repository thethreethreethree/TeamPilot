import { describe, it, expect } from "vitest";
import { assignmentStatus, currentDue, passedFor, type Attempt } from "../training";

const now = new Date("2026-11-20T12:00:00Z");

describe("training status — one derivation for rep, manager and bell", () => {
  it("due vs overdue with no attempts", () => {
    expect(assignmentStatus({ dueAt: "2026-11-25T00:00:00Z", attempts: [], passScore: 70, now })).toEqual({ state: "due", best: null });
    expect(assignmentStatus({ dueAt: "2026-11-19T00:00:00Z", attempts: [], passScore: 70, now })).toEqual({ state: "overdue", best: null });
  });
  it("with a pass mark: passed once any attempt passes; otherwise not passed yet (even if overdue)", () => {
    const a = (score: number, passed: boolean) => ({ score, applied: true, passed, createdAt: "x" });
    expect(assignmentStatus({ dueAt: "2026-11-19T00:00:00Z", attempts: [a(50, false)], passScore: 70, now })).toEqual({ state: "not_passed_yet", best: 50 });
    expect(assignmentStatus({ dueAt: "2026-11-19T00:00:00Z", attempts: [a(50, false), a(80, true)], passScore: 70, now })).toEqual({ state: "passed", best: 80 });
  });
  it("no pass mark: any attempt that used the skill is done", () => {
    expect(assignmentStatus({ dueAt: "2026-11-19T00:00:00Z", attempts: [{ score: 40, applied: true, passed: null, createdAt: "x" }], passScore: null, now })).toEqual({ state: "attempted", best: 40 });
  });
  it("the latest due-date change wins; none → the original", () => {
    expect(currentDue("2026-11-25", [])).toBe("2026-11-25");
    expect(currentDue("2026-11-25", [{ due_at: "2026-11-28" }, { due_at: "2026-12-01" }])).toBe("2026-12-01");
  });
  it("a practice that never reached the skill is not done, not passed, even with a mark of 0 (2026-12-21)", () => {
    expect(passedFor(0, null, false)).toBe(false);
    expect(passedFor(0, 0, false)).toBe(false);
    const due = new Date(Date.now() + 86_400_000).toISOString();
    const one: Attempt = { score: 0, applied: false, passed: false, createdAt: new Date().toISOString() };
    const unused: Attempt[] = [one];
    expect(assignmentStatus({ dueAt: due, attempts: unused, passScore: null }).state).toBe("not_passed_yet");
    // An older row recorded before this rule (pass mark 0 → passed) still doesn't complete it.
    expect(assignmentStatus({ dueAt: due, attempts: [{ ...one, passed: true }], passScore: 0 }).state).toBe("not_passed_yet");
    expect(assignmentStatus({ dueAt: due, attempts: [{ ...one, applied: true, score: 40, passed: null }], passScore: null }).state).toBe("attempted");
  });

  it("passedFor: ≥ mark passes; no mark → null", () => {
    expect(passedFor(70, 70)).toBe(true);
    expect(passedFor(69, 70)).toBe(false);
    expect(passedFor(99, null)).toBeNull();
  });
});
