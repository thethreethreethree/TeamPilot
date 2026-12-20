import { describe, it, expect } from "vitest";
import { accuracyBand, accuracyOverQuarter, latest, metrics, periodOf, periodRange, rollUp, shiftPeriod, standingAtEnd, type Submission, movement } from "../forecast";

/** The forecast board (0376; Gong M22): quarters, computed columns, the latest submission, roll-up, accuracy. */
describe("quarters", () => {
  it("of a date, its range, and stepping across a year", () => {
    expect(periodOf("2026-11-27")).toBe("2026-Q4");
    expect(periodRange("2026-Q4")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(periodRange("2028-Q1")).toEqual({ start: "2028-01-01", end: "2028-03-31" });
    expect(shiftPeriod("2026-Q4", 1)).toBe("2027-Q1");
    expect(shiftPeriod("2026-Q1", -1)).toBe("2025-Q4");
  });
});

describe("metrics", () => {
  const deals = [
    { repId: "a", status: "won" as const, amount: 1000, closedAt: "2026-11-02T10:00:00Z" },
    { repId: "a", status: "won" as const, amount: 500, closedAt: "2026-09-30T10:00:00Z" }, // last quarter
    { repId: "a", status: "open" as const, amount: 300, closeDate: "2026-12-15" },
    { repId: "a", status: "open" as const, amount: null, closeDate: "2026-12-20" },
    { repId: "b", status: "open" as const, amount: 900, closeDate: "2027-01-10" }, // next quarter
  ];
  it("closed won counts by when it closed; open by its expected close date; no amount is counted apart", () => {
    expect(metrics(deals, "2026-Q4", "a")).toEqual({ closedWon: 1000, closedWonCount: 1, openClosing: 300, openClosingCount: 2, openUnpriced: 1 });
    expect(metrics(deals, "2026-Q4").openClosing).toBe(300);
  });
  it("a win's quarter is its company-local close day when the API gives one (review 2026-12-14)", () => {
    // Won 18:00 Pacific on 31 March: 01:00 UTC on 1 April. Q1 by the company's day, Q2 by the UTC date.
    const late = [{ repId: "a", status: "won" as const, amount: 700, closedAt: "2027-04-01T01:00:00Z", closedOn: "2027-03-31" }];
    expect(metrics(late, "2027-Q1").closedWon).toBe(700);
    expect(metrics(late, "2027-Q2").closedWon).toBe(0);
    // Without closedOn it falls back to the UTC day, as before.
    expect(metrics([{ ...late[0]!, closedOn: undefined }], "2027-Q2").closedWon).toBe(700);
  });
});

describe("submissions", () => {
  const s = (userId: string, amount: number, createdAt: string, category: "commit" | "best_case" = "commit"): Submission => ({ userId, period: "2026-Q4", category, amount, createdAt });
  const subs = [s("a", 100, "2026-10-05T00:00:00Z"), s("a", 150, "2026-11-10T00:00:00Z"), s("b", 50, "2026-10-20T00:00:00Z"), s("a", 400, "2026-11-11T00:00:00Z", "best_case")];
  it("the latest per person and column is their forecast", () => {
    expect(latest(subs, "a", "2026-Q4", "commit")?.amount).toBe(150);
    expect(latest(subs, "c", "2026-Q4", "commit")).toBeNull();
  });
  it("a team rolls up its people's latest numbers, and says how many submitted", () => {
    expect(rollUp(subs, ["a", "b", "c"], "2026-Q4", "commit")).toEqual({ amount: 200, submitted: 2, of: 3 });
  });
  it("accuracy: Gong's bands; nothing closed is no ratio", () => {
    expect(accuracyBand(100, 100)?.band).toBe("green");
    expect(accuracyBand(80, 100)?.band).toBe("pink");
    expect(accuracyBand(125, 100)?.band).toBe("pink");
    expect(accuracyBand(50, 100)?.band).toBe("red");
    expect(accuracyBand(100, 0)).toBeNull();
  });
  it("accuracy over a quarter: the commit standing each week, from the first week anything was submitted", () => {
    const weeks = accuracyOverQuarter(subs, "a", "2026-Q4", 150);
    expect(weeks[0]).toEqual({ asOf: "2026-10-07", forecast: 100, accuracy: { ratio: 100 / 150, band: "red" } });
    expect(weeks.at(-1)).toMatchObject({ forecast: 150, accuracy: { band: "green" } });
  });
});

describe("accuracy snapshots end the day in the company zone (review 2026-12-20)", () => {
  it("a Commit submitted on a Pacific afternoon of the snapshot day counts for that week", () => {
    // Oct 7 is the first snapshot day; 17:00 Pacific on Oct 7 is 00:00 UTC on Oct 8.
    const s: Submission[] = [{ userId: "a", period: "2026-Q4", category: "commit", amount: 120, createdAt: "2026-10-08T00:00:00Z", deals: [] }];
    expect(accuracyOverQuarter(s, "a", "2026-Q4", 120, "America/Los_Angeles")[0]).toMatchObject({ asOf: "2026-10-07", forecast: 120 });
    expect(accuracyOverQuarter(s, "a", "2026-Q4", 120)[0]!.asOf).toBe("2026-10-14"); // in UTC it is the next week's
  });
});

describe("movement (F22.6)", () => {
  const sub = (amount: number, createdAt: string, ids: string[]) => ({ userId: "u", period: "2026-Q4", category: "commit" as const, amount, createdAt, deals: ids.map((id) => ({ id, amount: null })) });
  it("the latest against the one before: change, deals in and out", () => {
    expect(movement([sub(700, "2026-11-20", ["b", "c"]), sub(300, "2026-11-10", ["a", "b"])], "u", "2026-Q4", "commit")).toEqual({ change: 400, added: ["c"], dropped: ["a"], since: "2026-11-10" });
  });
  it("one submission has no movement", () => {
    expect(movement([sub(300, "2026-11-10", ["a"])], "u", "2026-Q4", "commit")).toBeNull();
  });
});

describe("ties (review 2026-11-27)", () => {
  it("latest and movement agree on which of two same-moment submissions is current", () => {
    const a = { userId: "u", period: "2026-Q4", category: "commit" as const, amount: 100, createdAt: "2026-11-20T00:00:00Z", deals: [] };
    const b = { ...a, amount: 200 };
    expect(latest([a, b], "u", "2026-Q4", "commit")!.amount).toBe(200);
    expect(movement([a, b], "u", "2026-Q4", "commit")!.change).toBe(100);
  });
});

describe("standingAtEnd — the number as it stood when the quarter ended", () => {
  const s = (amount: number, createdAt: string): Submission => ({ userId: "u", period: "2026-Q4", category: "commit", amount, createdAt });
  it("a Commit submitted for a finished quarter afterwards is not the one that stood", () => {
    const subs = [s(200, "2026-12-10T00:00:00Z"), s(120, "2027-01-03T09:00:00Z")];
    expect(latest(subs, "u", "2026-Q4", "commit")?.amount).toBe(120);
    expect(standingAtEnd(subs, "u", "2026-Q4", "commit")?.amount).toBe(200);
  });
  it("the last day counts in every time zone: up to 12 hours past UTC midnight, not after", () => {
    expect(standingAtEnd([s(150, "2027-01-01T11:59:00Z")], "u", "2026-Q4", "commit")?.amount).toBe(150);
    expect(standingAtEnd([s(150, "2027-01-01T12:01:00Z")], "u", "2026-Q4", "commit")).toBeNull();
  });
});
