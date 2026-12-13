import { describe, expect, it } from "vitest";
import { suggestedForecast } from "../suggestedForecast";
import type { OddsTable } from "../dealOdds";
import type { FDeal } from "../forecast";

const table = (won: Record<string, number>, lost: Record<string, number>): OddsTable => {
  const byLevel = { at_risk: { won: won.at_risk ?? 0, lost: lost.at_risk ?? 0 }, watch: { won: won.watch ?? 0, lost: lost.watch ?? 0 }, ok: { won: won.ok ?? 0, lost: lost.ok ?? 0 } };
  return { closed: Object.values(byLevel).reduce((s, b) => s + b.won + b.lost, 0), byLevel };
};
// ok: (8+1)/(8+2+2)=75%; at_risk: (1+1)/(1+4+2)=29%; watch: 0 closed — too few.
const T = table({ ok: 8, at_risk: 1 }, { ok: 2, at_risk: 4 });
const deal = (id: string, over: Partial<FDeal>): FDeal => ({ id, repId: "me", status: "open", amount: 1000, closeDate: "2026-11-20", ...over });

describe("suggestedForecast (C-FCST-21)", () => {
  const judge = (d: FDeal) => (d.id === "risky" ? "at_risk" : d.id === "watchy" ? "watch" : "ok") as "ok" | "at_risk" | "watch";
  it("closed won plus each open deal in the quarter at the team's own odds for its level", () => {
    const s = suggestedForecast([
      deal("won", { status: "won", amount: 500, closedAt: "2026-10-05T00:00:00Z" }),
      deal("a", {}),
      deal("risky", { amount: 700 }),
      deal("later", { closeDate: "2027-02-01" }),
      deal("lost", { status: "lost" }),
    ], {}, "2026-Q4", judge, T);
    expect(s).toEqual({ ready: true, amount: 500 + 750 + 203, won: 500, fromOpen: 953, open: 2, unpriced: 0 });
  });
  it("omitted deals are left out; a deal with no amount is counted, not valued; a person's share is used", () => {
    const s = suggestedForecast([
      deal("a", { split: [{ userId: "me", pct: 50 }, { userId: "you", pct: 50 }] }),
      deal("o", {}),
      deal("n", { amount: null }),
    ], { o: "omitted" }, "2026-Q4", judge, T, "me");
    expect(s).toMatchObject({ ready: true, amount: 375, fromOpen: 375, open: 2, unpriced: 1 });
  });
  it("no suggestion when a deal's level has too little history, naming the level", () => {
    const s = suggestedForecast([deal("a", {}), deal("watchy", {})], {}, "2026-Q4", judge, T);
    expect(s).toEqual({ ready: false, won: 0, open: 2, short: ["watch"] });
  });
});
