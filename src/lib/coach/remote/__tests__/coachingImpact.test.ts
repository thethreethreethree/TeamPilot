import { describe, it, expect } from "vitest";
import { coachedMonths, coachingImpact, firstCompletions, monthsBetween, programImpact } from "../coachingImpact";

/** C-ENAB-47: deals split by whether the rep was coached in the month they closed; a rate from 5 closed deals a side. */
describe("coaching impact", () => {
  it("months between, across a year end; none when the end is first", () => {
    expect(monthsBetween("2026-11-20T00:00:00Z", "2027-01-02T00:00:00Z")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(monthsBetween("2026-12-05T00:00:00Z", "2026-12-06T00:00:00Z")).toEqual(["2026-12"]);
    expect(monthsBetween("2026-12-05T00:00:00Z", "2026-11-06T00:00:00Z")).toEqual([]);
  });
  it("a plan covers created to ended (or now); a coached mark is its own month", () => {
    const m = coachedMonths({
      plans: [{ repId: "a", createdAt: "2026-09-10T00:00:00Z", endedAt: "2026-10-01T00:00:00Z" }, { repId: "b", createdAt: "2026-12-01T00:00:00Z", endedAt: null }],
      coachedMarks: [{ repId: "a", at: "2026-06-15T00:00:00Z" }],
      now: "2026-12-14T00:00:00Z",
    });
    expect([...m.get("a")!].sort()).toEqual(["2026-06", "2026-09", "2026-10"]);
    expect([...m.get("b")!]).toEqual(["2026-12"]);
  });
  it("splits each rep's closed deals; a rate only from 5 a side; the team sums", () => {
    const coached = new Map([["a", new Set(["2026-10"])]]);
    const d = (repId: string, status: "won" | "lost", m: string) => ({ repId, status, closedAt: `${m}-15T00:00:00Z` });
    const deals = [
      ...["won", "won", "won", "won", "lost"].map((s) => d("a", s as "won" | "lost", "2026-10")),
      ...["won", "lost", "lost"].map((s) => d("a", s as "won" | "lost", "2026-08")),
      d("b", "won", "2026-10"),
    ];
    const out = coachingImpact(deals, coached);
    const a = out.reps.find((r) => r.repId === "a")!;
    expect(a.coached).toEqual({ won: 4, lost: 1, rate: 0.8 });
    expect(a.notCoached).toEqual({ won: 1, lost: 2, rate: null });
    expect(a.coachedMonths).toBe(1);
    expect(out.reps.find((r) => r.repId === "b")!.notCoached).toEqual({ won: 1, lost: 0, rate: null });
    expect(out.team.coached).toEqual({ won: 4, lost: 1, rate: 0.8 });
    expect(out.team.notCoached).toEqual({ won: 2, lost: 2, rate: null });
  });
});

describe("practice and win rate", () => {
  it("first completion per rep and scenario: a pass, or any attempt without a mark; a fail never counts", () => {
    const out = firstCompletions([
      { repId: "a", scenarioId: "s", at: "2026-10-05", passed: false },
      { repId: "a", scenarioId: "s", at: "2026-10-09", passed: true },
      { repId: "a", scenarioId: "s", at: "2026-10-07", passed: true },
      { repId: "b", scenarioId: "t", at: "2026-09-01", passed: null },
      { repId: "c", scenarioId: "s", at: "2026-09-01", passed: false },
    ]);
    expect(out).toEqual([{ repId: "a", scenarioId: "s", at: "2026-10-07" }, { repId: "b", scenarioId: "t", at: "2026-09-01" }]);
  });
  it("each completer's own deals before vs after; others' deals never count", () => {
    const d = (repId: string, status: "won" | "lost", closedAt: string) => ({ repId, status, closedAt });
    const out = programImpact(
      [d("a", "lost", "2026-09-01"), d("a", "won", "2026-11-01"), d("a", "won", "2026-11-02"), d("z", "won", "2026-11-03")],
      [{ repId: "a", scenarioId: "s", at: "2026-10-07" }],
    );
    expect(out).toEqual([{ scenarioId: "s", reps: 1, before: { won: 0, lost: 1, rate: null }, after: { won: 2, lost: 0, rate: null } }]);
  });
});

describe("coached months inside the window (review 2026-12-14)", () => {
  it("a plan that began before the window counts only its months inside it; one that ended before counts none", () => {
    const m = coachedMonths({
      plans: [{ repId: "a", createdAt: "2025-04-10T00:00:00Z", endedAt: null }, { repId: "b", createdAt: "2025-01-01T00:00:00Z", endedAt: "2025-02-01T00:00:00Z" }],
      coachedMarks: [],
      now: "2026-12-14T00:00:00Z",
      since: "2025-12-14T00:00:00Z",
    });
    expect(m.get("a")!.size).toBe(13);
    expect([...m.get("a")!][0]).toBe("2025-12");
    expect(m.has("b")).toBe(false);
  });
});

describe("firstCompletions and a practice that never reached the skill (2026-12-21)", () => {
  it("is not a completion", async () => {
    const { firstCompletions } = await import("../coachingImpact");
    expect(firstCompletions([{ repId: "r", scenarioId: "s", at: "2026-12-01", passed: null, applied: false }])).toEqual([]);
    expect(firstCompletions([{ repId: "r", scenarioId: "s", at: "2026-12-01", passed: null, applied: true }])).toHaveLength(1);
  });
});
