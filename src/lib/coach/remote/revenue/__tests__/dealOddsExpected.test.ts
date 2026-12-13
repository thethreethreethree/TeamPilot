import { describe, it, expect } from "vitest";
import { expectedValue, oddsFor, type OddsTable } from "../dealOdds";

/** C-DEAL-55: amount × the team's own odds at the deal's level; nothing guessed. */
describe("expectedValue", () => {
  const t: OddsTable = { closed: 20, byLevel: { ok: { won: 8, lost: 2 }, at_risk: { won: 1, lost: 7 }, watch: { won: 1, lost: 1 } } };
  it("amount × the odds at the level", () => {
    expect(expectedValue(1000, oddsFor(t, "ok"))).toBe(750); // (8+1)/(10+2) = 75%
    expect(expectedValue(1000, oddsFor(t, "at_risk"))).toBe(200); // (1+1)/(8+2) = 20%
  });
  it("null without an amount or with too few closed deals at the level", () => {
    expect(expectedValue(null, oddsFor(t, "ok"))).toBeNull();
    expect(expectedValue(1000, oddsFor(t, "watch"))).toBeNull();
  });
});
