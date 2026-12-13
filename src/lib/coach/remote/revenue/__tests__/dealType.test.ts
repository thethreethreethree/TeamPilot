import { describe, it, expect } from "vitest";
import { dealTypeEvent, dealTypeOf, latestDealTypes } from "../dealType";
import { eventValue } from "../../macroMode";
import { valueWord } from "../fieldHistory";
import { filterDeals, type BoardDeal } from "../dealBoard";
import { groupRollUp } from "../dealGroups";

/** 0476 (C-DEAL-13): a deal's type — new business, upsell or renewal — set, cleared, filtered on and rolled up. */
describe("deal type", () => {
  it("stores one of the fixed types or a clear; refuses anything else", () => {
    expect(dealTypeEvent("upsell")).toEqual({ type: "upsell" });
    expect(dealTypeEvent(null)).toEqual({ type: null });
    expect(dealTypeEvent("")).toEqual({ type: null });
    expect(dealTypeEvent("partner")).toBeNull();
    expect(dealTypeEvent(3)).toBeNull();
    expect(eventValue("deal_type", "renewal")).toEqual({ type: "renewal" });
    expect(eventValue("deal_type", "Upsell")).toBeNull();
  });
  it("reads the type out of a stored value; junk reads as none", () => {
    expect(dealTypeOf({ type: "new_business" })).toBe("new_business");
    expect(dealTypeOf({ type: "x" })).toBeNull();
    expect(dealTypeOf(null)).toBeNull();
  });
  it("the latest event decides, a clear included; ties go to the larger id", () => {
    const m = latestDealTypes([
      { id: 1, prospect_id: "a", kind: "deal_type", value: { type: "upsell" }, created_at: "2026-12-01" },
      { id: 2, prospect_id: "a", kind: "deal_type", value: { type: null }, created_at: "2026-12-02" },
      { id: 3, prospect_id: "b", kind: "deal_type", value: { type: "renewal" }, created_at: "2026-12-02" },
      { id: 4, prospect_id: "b", kind: "deal_type", value: { type: "upsell" }, created_at: "2026-12-02" },
      { id: 5, prospect_id: "c", kind: "region", value: { text: "EMEA" }, created_at: "2026-12-03" },
    ]);
    expect([...m]).toEqual([["b", "upsell"]]);
  });
  it("the field history says it in words", () => {
    const fmt = { money: (n: number) => `$${n}`, date: (d: string) => d };
    expect(valueWord("deal_type", { type: "new_business" }, fmt)).toBe("New business");
    expect(valueWord("deal_type", { type: null }, fmt)).toBe("none");
  });
  it("the board filters by a type or by none set", () => {
    const d = (id: string, dealType: BoardDeal["dealType"]): BoardDeal => ({ id, repId: "r", name: id, status: "open", stageLabel: null, amount: 1, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01", nextTodo: null, dealType });
    const all = [d("a", "upsell"), d("b", "renewal"), d("c", null)];
    expect(filterDeals(all, { dealType: "upsell" }, "2026-12-13").map((x) => x.id)).toEqual(["a"]);
    expect(filterDeals(all, { dealType: "(none)" }, "2026-12-13").map((x) => x.id)).toEqual(["c"]);
  });
  it("the forecast rolls up by type, by its word, with Not set last", () => {
    const deals = [
      { id: "a", repId: "r", status: "won" as const, amount: 100, closedAt: "2026-11-01", dealType: "upsell" as const },
      { id: "b", repId: "r", status: "open" as const, amount: 50, closeDate: "2026-12-20", dealType: "new_business" as const },
      { id: "c", repId: "r", status: "open" as const, amount: 10, closeDate: "2026-12-20", dealType: null },
    ];
    const rows = groupRollUp(deals, {}, "2026-Q4", "deal_type");
    expect(rows.map((r) => [r.group, r.closedWon, r.openClosing])).toEqual([["Upsell", 100, 0], ["New business", 0, 50], ["Not set", 0, 10]]);
  });
});
