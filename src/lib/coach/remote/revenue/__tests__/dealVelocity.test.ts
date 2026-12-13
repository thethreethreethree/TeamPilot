import { describe, it, expect } from "vitest";
import { dealVelocity, MIN_SIMILAR } from "../dealVelocity";

const TODAY = "2026-11-23";
const won = (id: string, amount: number | null, took: number) => {
  const c = new Date(Date.parse("2026-06-01T12:00:00Z"));
  const e = new Date(c.getTime() + took * 86_400_000);
  return { id, status: "won" as const, amount, createdAt: c.toISOString(), closedAt: e.toISOString() };
};
const history = [won("a", 1000, 10), won("b", 1500, 20), won("c", 800, 30), won("d", 1200, 40), won("e", 900, 50), won("big", 50000, 300), { id: "l", status: "lost" as const, amount: 1000, createdAt: "2026-01-01", closedAt: "2026-02-01" }];
const open = (createdAt: string, amount: number | null = 1000) => ({ id: "o", status: "open" as const, amount, createdAt });

describe("dealVelocity (C-DEAL-58)", () => {
  it("slower than usual when open longer than 3 in 4 similar won deals took", () => {
    const v = dealVelocity(open("2026-10-01"), history, TODAY)!; // 53 days
    expect(v).toEqual({ slow: true, openDays: 53, similar: 5, p75: 40, median: 30 });
    expect(dealVelocity(open("2026-10-20"), history, TODAY)!.slow).toBe(false); // 34 days
    expect(dealVelocity(open("2026-10-14"), history, TODAY)!.openDays).toBe(40); // exactly the 75th: not slower
    expect(dealVelocity(open("2026-10-14"), history, TODAY)!.slow).toBe(false);
  });
  it("similar means half to double the amount; lost deals never count; under the minimum there is no comparison", () => {
    expect(dealVelocity(open("2026-10-01", 30000), history, TODAY)).toBeNull(); // only "big" is similar
    expect(dealVelocity(open("2026-10-01"), history.slice(0, MIN_SIMILAR - 1), TODAY)).toBeNull();
  });
  it("a deal with no amount is compared with every won deal", () => {
    expect(dealVelocity(open("2026-10-01", null), history, TODAY)!.similar).toBe(6);
  });
  it("a closed deal, or one with no start day, gets nothing", () => {
    expect(dealVelocity({ ...open("2026-01-01"), status: "won" }, history, TODAY)).toBeNull();
    expect(dealVelocity({ id: "o", status: "open", amount: 1000, createdAt: null }, history, TODAY)).toBeNull();
  });
});
