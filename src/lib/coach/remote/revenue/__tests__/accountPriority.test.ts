import { describe, it, expect } from "vitest";
import { accountPriority, byPriority } from "../accountPriority";

/** C-ACCT-14: the stated points, each from its own flag; ties to the larger open amount, then the name. */
const NOW = Date.parse("2026-12-13T12:00:00Z");
const a = (o: Record<string, unknown>) => ({ name: "A", openDeals: 0, openAmount: 0, wonDeals: 0, ...o });

describe("accountPriority", () => {
  it("each flag adds its points with a reason", () => {
    expect(accountPriority(a({ wonDeals: 1, health: { verdict: "at_risk" } }), NOW)).toEqual({ points: 3, reasons: ["Customer at risk"] });
    expect(accountPriority(a({ wonDeals: 1, openDeals: 2, health: { verdict: "at_risk" } }), NOW).points).toBe(5);
    expect(accountPriority(a({ openDeals: 1, health: { verdict: "watch" } }), NOW)).toEqual({ points: 2, reasons: ["Open deals, health on watch"] });
    expect(accountPriority(a({ openDeals: 1, disengaging: { quietDays: 40, callsBefore: 3 } }), NOW)).toEqual({ points: 2, reasons: ["Quiet 40 days after 3 calls"] });
  });
  it("ready for a deal counts 2 and swallows its openings; openings alone count 1; nothing is 0", () => {
    expect(accountPriority(a({ health: { verdict: "healthy", expansion: 2 } }), NOW)).toEqual({ points: 2, reasons: ["Ready for a deal"] });
    expect(accountPriority(a({ openDeals: 1, health: { verdict: "healthy", expansion: 1 } }), NOW)).toEqual({ points: 1, reasons: ["1 opening to sell more"] });
    expect(accountPriority(a({ openDeals: 1, health: { verdict: "healthy" } }), NOW)).toEqual({ points: 0, reasons: [] });
  });
  it("byPriority: most points first, then open amount, then name; the input is untouched", () => {
    const rows = [a({ name: "Zed", openDeals: 1, openAmount: 50 }), a({ name: "Beta", openDeals: 1, openAmount: 500 }), a({ name: "Risky", wonDeals: 1, health: { verdict: "at_risk" } }), a({ name: "Alpha", openDeals: 1, openAmount: 50 })];
    expect(byPriority(rows, NOW).map((r) => r.name)).toEqual(["Risky", "Beta", "Alpha", "Zed"]);
    expect(rows[0]!.name).toBe("Zed");
  });
});
