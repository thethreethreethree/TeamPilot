import { describe, it, expect } from "vitest";
import { keyDeals, type FDeal } from "../forecast";

const d = (id: string, amount: number | null, closeDate: string | null, status: FDeal["status"] = "open"): FDeal => ({ id, name: id, repId: "r1", status, amount, closeDate });

describe("keyDeals (C-FCST-22)", () => {
  const deals = [
    d("small", 1_000, "2026-11-02"),
    d("big", 50_000, "2026-12-20"),
    d("mid-late", 20_000, "2026-12-30"),
    d("mid-early", 20_000, "2026-10-05"),
    d("next-quarter", 90_000, "2027-01-03"),
    d("won", 80_000, "2026-11-01", "won"),
    d("unpriced", null, "2026-11-01"),
    d("zero", 0, "2026-11-01"),
    d("omitted", 70_000, "2026-11-01"),
    d("no-date", 60_000, null),
  ];
  const categories = { omitted: "omitted", big: "commit" };

  it("lists the quarter's open, priced, not-omitted deals, largest first, then earliest close", () => {
    const k = keyDeals(deals, categories, "2026-Q4");
    expect(k.deals.map((x) => x.deal.id)).toEqual(["big", "mid-early", "mid-late", "small"]);
    expect(k.deals[0]!.category).toBe("commit");
    expect(k.deals[1]!.category).toBeNull();
    expect(k.outOf).toBe(4);
    expect(k.total).toBe(91_000);
  });

  it("keeps at most the limit, and says how many there were", () => {
    const k = keyDeals(deals, categories, "2026-Q4", 2);
    expect(k.deals.map((x) => x.deal.id)).toEqual(["big", "mid-early"]);
    expect(k.outOf).toBe(4);
    expect(k.total).toBe(70_000);
  });

  it("is empty for a quarter with no qualifying deal", () => {
    expect(keyDeals(deals, categories, "2026-Q2")).toEqual({ deals: [], outOf: 0, total: 0 });
  });
});
