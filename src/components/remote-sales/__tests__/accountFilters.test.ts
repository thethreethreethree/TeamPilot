import { describe, it, expect } from "vitest";
import { applyAccountFilters } from "../RemoteAccounts";

/** Accounts list filters (0410; F21.1): activity, open deals only, no call in N days (never called counts as quiet). */
const NOW = Date.parse("2026-11-30T12:00:00Z");
const rows = [
  { id: "a", openDeals: 2, lastCallAt: "2026-11-25T12:00:00Z", activity: { level: "high" } },
  { id: "b", openDeals: 0, lastCallAt: "2026-08-01T12:00:00Z", activity: { level: "inactive" } },
  { id: "c", openDeals: 1, lastCallAt: null, activity: { level: "low" } },
];
describe("accounts list filters", () => {
  it("each filter keeps what it names, and they combine", () => {
    expect(applyAccountFilters(rows, {}, NOW).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(applyAccountFilters(rows, { activity: "high" }, NOW).map((r) => r.id)).toEqual(["a"]);
    expect(applyAccountFilters(rows, { openOnly: true }, NOW).map((r) => r.id)).toEqual(["a", "c"]);
    expect(applyAccountFilters(rows, { quietDays: 30 }, NOW).map((r) => r.id)).toEqual(["b", "c"]);
    expect(applyAccountFilters(rows, { quietDays: 30, openOnly: true }, NOW).map((r) => r.id)).toEqual(["c"]);
  });
});

describe("accounts quiet filter — a logged reply counts (E36)", () => {
  it("an account with an old call but a recent reply isn't quiet; an old reply doesn't rescue it", () => {
    const r = [
      { id: "x", openDeals: 1, lastCallAt: "2026-08-01T12:00:00Z", lastReplyAt: "2026-11-28T12:00:00Z" },
      { id: "y", openDeals: 1, lastCallAt: "2026-08-01T12:00:00Z", lastReplyAt: "2026-09-01T12:00:00Z" },
      { id: "z", openDeals: 1, lastCallAt: null, lastReplyAt: "2026-11-29T12:00:00Z" },
    ];
    expect(applyAccountFilters(r, { quietDays: 30 }, NOW).map((a) => a.id)).toEqual(["y"]);
  });
});

describe("expansion filter (C-ACCT-09)", () => {
  it("keeps accounts with at least one cited opening; 0 and not-asked are left out", () => {
    const r = [
      { id: "a", openDeals: 0, lastCallAt: null, health: { verdict: "healthy", expansion: 1 } },
      { id: "b", openDeals: 0, lastCallAt: null, health: { verdict: "healthy", expansion: 0 } },
      { id: "c", openDeals: 0, lastCallAt: null, health: { verdict: "watch", expansion: null } },
      { id: "d", openDeals: 0, lastCallAt: null, health: null },
    ];
    expect(applyAccountFilters(r, { expansion: true }, NOW).map((x) => x.id)).toEqual(["a"]);
  });
});


describe("ready-for-a-deal filter (C-ENG-29)", () => {
  it("keeps accounts with no open deal and a live signal", () => {
    const r = [
      { id: "a", openDeals: 0, lastCallAt: null, health: { verdict: "healthy", expansion: 1 } },
      { id: "b", openDeals: 2, lastCallAt: null, health: { verdict: "healthy", expansion: 1 } },
      { id: "c", openDeals: 0, lastCallAt: null, activity: { level: "low", calls90: 1 } },
      { id: "d", openDeals: 0, lastCallAt: null, activity: { level: "high", calls90: 6 } },
    ];
    expect(applyAccountFilters(r, { target: true }, NOW).map((x) => x.id)).toEqual(["a", "d"]);
  });
});

describe("accounts onboarding filters (C-CS-08)", () => {
  const base = { openDeals: 0, wonDeals: 1, lastCallAt: null };
  const r = [
    { ...base, id: "on", onboarding: { status: "onboarding" } },
    { ...base, id: "st", onboarding: { status: "stalled" } },
    { ...base, id: "done", onboarding: { status: "complete" } },
    { ...base, id: "none", onboarding: null },
  ];
  it("In onboarding keeps the in-progress and the stalled; Stalled keeps only the stalled", () => {
    expect(applyAccountFilters(r, { onboarding: true }).map((a) => a.id)).toEqual(["on", "st"]);
    expect(applyAccountFilters(r, { stalled: true }).map((a) => a.id)).toEqual(["st"]);
    expect(applyAccountFilters(r, {}).map((a) => a.id)).toEqual(["on", "st", "done", "none"]);
  });
});
