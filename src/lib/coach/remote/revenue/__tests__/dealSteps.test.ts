import { describe, it, expect } from "vitest";
import { allowedStep, replaySteps, type DecisionRow } from "../dealSteps";

/** R20a: a brief's next step is open, added (a to-do) or declined; a decline can be taken back; an added step is final. */
const row = (step: number, decision: DecisionRow["decision"], at: string, task_id: string | null = null): DecisionRow => ({ step, decision, task_id, actor_id: "u1", created_at: at });

describe("deal step decisions", () => {
  it("allowed: open → added or declined; declined → reopened", () => {
    expect(allowedStep("open", "added")).toBe(true);
    expect(allowedStep("open", "declined")).toBe(true);
    expect(allowedStep("declined", "reopened")).toBe(true);
  });
  it("refused: an added step can't be declined, reopened or added again; open can't be reopened; declined can't be added", () => {
    for (const d of ["added", "declined", "reopened"] as const) expect(allowedStep("added", d)).toBe(false);
    expect(allowedStep("open", "reopened")).toBe(false);
    expect(allowedStep("declined", "added")).toBe(false);
    expect(allowedStep("declined", "declined")).toBe(false);
  });
  it("replay: the latest allowed row wins; a forbidden row is ignored; reopened is open again", () => {
    const s = replaySteps([
      row(0, "added", "2026-12-01", "t1"),
      row(0, "declined", "2026-12-02"), // ignored: added is final
      row(1, "declined", "2026-12-01"),
      row(1, "reopened", "2026-12-02"),
      row(1, "added", "2026-12-03", "t2"),
      row(2, "declined", "2026-12-04"),
      row(3, "reopened", "2026-12-04"), // ignored: nothing to reopen
    ]);
    expect(s[0]).toMatchObject({ state: "added", taskId: "t1", at: "2026-12-01" });
    expect(s[1]).toMatchObject({ state: "added", taskId: "t2" });
    expect(s[2]).toMatchObject({ state: "declined", taskId: null, at: "2026-12-04" });
    expect(s[3]).toBeUndefined();
  });
});

import { stepSource } from "../dealSteps";
describe("R20b: which call a next step comes from", () => {
  const dates = { s1: "2026-12-03T10:00:00Z", s2: "2026-11-21T10:00:00Z", s3: "2026-11-22T10:00:00Z" };
  it("allowed: the newest cited call's day; within two weeks is recent", () => {
    expect(stepSource([{ sessionId: "s2" }, { sessionId: "s1" }], dates, "2026-12-06")).toEqual({ day: "2026-12-03", old: false });
    expect(stepSource([{ sessionId: "s3" }], dates, "2026-12-06")).toEqual({ day: "2026-11-22", old: false }); // 14 days: still recent
  });
  it("refused: over two weeks is marked old; unknown calls claim nothing", () => {
    expect(stepSource([{ sessionId: "s2" }], dates, "2026-12-06")).toEqual({ day: "2026-11-21", old: true }); // 15 days
    expect(stepSource([{ sessionId: "zz" }], dates, "2026-12-06")).toBeNull();
    // The day of a call in the reader's zone: 23:00 UTC on Dec 2 is the morning of Dec 3 in Manila.
    const manila = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(iso));
    expect(stepSource([{ sessionId: "m" }], { m: "2026-12-02T23:00:00Z" }, "2026-12-03", manila)).toEqual({ day: "2026-12-03", old: false });
    expect(stepSource([{ sessionId: "m" }], { m: "2026-12-02T23:00:00Z" }, "2026-12-03")).toEqual({ day: "2026-12-02", old: false }); // the UTC reading
    expect(stepSource([], dates, "2026-12-06")).toBeNull();
  });
});
