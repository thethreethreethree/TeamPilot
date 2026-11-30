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
