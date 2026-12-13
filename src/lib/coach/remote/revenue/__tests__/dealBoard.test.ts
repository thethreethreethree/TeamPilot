import { describe, it, expect } from "vitest";
import { byStage, closeMatches, filterDeals, kindOf, rollUp, sortDeals, type BoardDeal } from "../dealBoard";

/** The deal board's filters, roll-ups and stage grouping (revenue Phase 2): matching and refused pairs. */
const T = "2026-11-27";
const deal = (o: Partial<BoardDeal>): BoardDeal => ({
  id: "d", repId: "r", name: "Deal", status: "open", stageLabel: null, amount: 100, closeDate: null,
  nextCallDate: "2026-11-30", lastCallAt: "2026-11-25T10:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: null, ...o,
});

describe("close periods", () => {
  it("this month, next month, quarters, overdue, none", () => {
    expect(closeMatches("2026-11-30", "this_month", T)).toBe(true);
    expect(closeMatches("2026-12-01", "this_month", T)).toBe(false);
    expect(closeMatches("2026-12-15", "next_month", T)).toBe(true);
    expect(closeMatches("2026-10-01", "this_quarter", T)).toBe(true);
    expect(closeMatches("2027-01-10", "this_quarter", T)).toBe(false);
    expect(closeMatches("2027-01-10", "next_quarter", T)).toBe(true);
    expect(closeMatches("2026-11-26", "overdue", T)).toBe(true);
    expect(closeMatches("2026-11-27", "overdue", T)).toBe(false);
    expect(closeMatches(null, "none", T)).toBe(true);
    expect(closeMatches(null, "this_month", T)).toBe(false);
  });
  it("next month across a year end", () => {
    expect(closeMatches("2027-01-05", "next_month", "2026-12-10")).toBe(true);
  });
});

describe("filters", () => {
  const a = deal({ id: "a", stageLabel: "Demo", accountId: "acc1", accountName: "Acme", closeDate: "2026-11-30" });
  const b = deal({ id: "b", stageLabel: "Proposal", nextCallDate: null, lastCallAt: null, createdAt: "2026-10-01T00:00:00Z" });
  const c = deal({ id: "c", status: "won" });
  const ids = (xs: BoardDeal[]) => xs.map((x) => x.id);
  it("stage ignores case; '(none)' finds deals with no stage", () => {
    expect(ids(filterDeals([a, b, c], { stage: "demo" }, T))).toEqual(["a"]);
    expect(ids(filterDeals([a, b, c], { stage: "(none)" }, T))).toEqual(["c"]);
  });
  it("amount range is inclusive; with a bound set, a deal with no amount is left out; no bound keeps everyone", () => {
    const big = deal({ id: "big", amount: 50_000 }), mid = deal({ id: "mid", amount: 10_000 }), none = deal({ id: "none", amount: null });
    const all = [big, mid, none];
    expect(ids(filterDeals(all, { minAmount: 10_000 }, T))).toEqual(["big", "mid"]);
    expect(ids(filterDeals(all, { maxAmount: 10_000 }, T))).toEqual(["mid"]);
    expect(ids(filterDeals(all, { minAmount: 10_001, maxAmount: 50_000 }, T))).toEqual(["big"]);
    expect(ids(filterDeals(all, { minAmount: 0 }, T))).toEqual(["big", "mid"]);
    expect(ids(filterDeals(all, {}, T))).toEqual(["big", "mid", "none"]);
  });
  it("account, status, text", () => {
    expect(ids(filterDeals([a, b, c], { accountId: "acc1" }, T))).toEqual(["a"]);
    expect(ids(filterDeals([a, b, c], { status: "won" }, T))).toEqual(["c"]);
    expect(ids(filterDeals([a, b, c], { q: "acme" }, T))).toEqual(["a"]);
  });
  it("risk uses dealRisk's verdict", () => {
    // b: no next call and gone quiet → at risk; a: healthy
    expect(ids(filterDeals([a, b], { risk: "at_risk" }, T))).toEqual(["b"]);
    expect(ids(filterDeals([a, b], { risk: "flagged" }, T))).toEqual(["b"]);
    expect(ids(filterDeals([a, b], { risk: "ok" }, T))).toEqual(["a"]);
  });
  it("no filter keeps everything", () => {
    expect(filterDeals([a, b, c], {}, T)).toHaveLength(3);
  });
});

describe("roll-ups and stages", () => {
  it("a deal with no amount is counted apart, never as 0", () => {
    expect(rollUp([deal({ amount: 50 }), deal({ amount: null })])).toEqual({ count: 2, amount: 50, unpriced: 1 });
  });
  it("groups in the company's order; unlisted labels after, then no stage", () => {
    const stages = [{ name: "Discovery", kind: "open" as const }, { name: "Demo", kind: "open" as const }, { name: "Won", kind: "won" as const }];
    const g = byStage([deal({ stageLabel: "demo" }), deal({ stageLabel: "Legal" }), deal({ stageLabel: null }), deal({ status: "won", stageLabel: "Won" })], stages);
    expect(g.map((x) => [x.name, x.listed, x.deals.length])).toEqual([["Discovery", true, 0], ["Demo", true, 1], ["Legal", false, 1], ["No stage", false, 1]]);
  });
  it("with no list, labels group as they are", () => {
    expect(byStage([deal({ stageLabel: "Demo" })], null).map((x) => x.name)).toEqual(["Demo"]);
  });
  it("kindOf reads the list; an unlisted name is null", () => {
    expect(kindOf([{ name: "Signed", kind: "won" }], " signed ")).toBe("won");
    expect(kindOf([{ name: "Signed", kind: "won" }], "Other")).toBeNull();
    expect(kindOf(null, "Signed")).toBeNull();
  });
});

import { visibleColumns, sameFilters as same15b } from "../dealBoard";
describe("R15b: board columns", () => {
  it("allowed: every column not hidden, in board order; the playbook column only when a deal has one", () => {
    expect(visibleColumns(undefined, false)).toEqual(["account", "amount", "close", "category", "lastCall", "nextCall", "contacts", "risk", "todo"]);
    expect(visibleColumns(["contacts", "todo"], true)).toEqual(["account", "amount", "close", "category", "lastCall", "nextCall", "risk", "playbook"]);
    // 0476 (C-DEAL-13): the Type column only when some deal has a type.
    expect(visibleColumns(undefined, false, false, false, false, true)).toContain("dealType");
    expect(visibleColumns(["dealType"], false, false, false, false, true)).not.toContain("dealType");
  });
  it("refused: an unknown name hides nothing; hidden columns aren't a filter for matching a view", () => {
    expect(visibleColumns(["deal", "bogus"], false).length).toBe(9);
    expect(same15b({ status: "open", hide: ["todo"] }, { status: "open" })).toBe(true);
    expect(same15b({ status: "open", hide: ["todo"] }, { status: "won" })).toBe(false);
  });
});

describe("sortDeals (C-DEAL-03)", () => {
  const d = (id: string, o: Record<string, unknown>) => ({ id, repId: "r", name: id, status: "open" as const, stageLabel: null, amount: null, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-11-01T00:00:00Z", nextTodo: null, ...o });
  const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);
  const deals = [
    d("a", { amount: 100, closeDate: "2026-12-20", lastCallAt: "2026-12-01T10:00:00Z", nextTodo: { due: "2026-12-15" } }),
    d("b", {}),
    d("c", { amount: 900, closeDate: "2026-12-05", lastCallAt: "2026-11-01T10:00:00Z", lastReplyAt: "2026-12-10T08:00:00Z", nextTodo: { due: null } }),
    d("e", { amount: 100, closeDate: "2026-12-05", nextTodo: { due: "2026-12-01" } }),
  ];
  it("biggest amount first, ties keep list order, no amount last", () => expect(ids(sortDeals(deals, "amount"))).toEqual(["c", "a", "e", "b"]));
  it("C-DEAL-55: highest expected value first; unknown last; without odds yet the list order", () => {
    const ev: Record<string, number | null> = { a: 90, b: null, c: 45, e: 60 };
    expect(ids(sortDeals(deals, "expected", (x) => ev[x.id] ?? null))).toEqual(["a", "e", "c", "b"]);
    expect(ids(sortDeals(deals, "expected"))).toEqual(["a", "b", "c", "e"]);
  });
  it("closing soonest first; no close date last", () => expect(ids(sortDeals(deals, "close"))).toEqual(["c", "e", "a", "b"]));
  it("most recent contact first, a reply counting as contact; never contacted last, in list order", () => expect(ids(sortDeals(deals, "lastContact"))).toEqual(["c", "a", "b", "e"]));
  it("next to-do due first; a to-do with no date after dated ones; no to-do last", () => expect(ids(sortDeals(deals, "todo"))).toEqual(["e", "a", "c", "b"]));
  it("C-DEAL-65: most active in 4 weeks first; activity not loaded sorts last, never as nothing", () => {
    const w = (n: number) => [{ calls: n, emails: 0, meetings: 0 }, ...Array.from({ length: 7 }, () => ({ calls: 0, emails: 0, meetings: 0 }))];
    const xs = [d("q", { activity: w(0) }), d("u", {}), d("h", { activity: w(5) }), d("m", { activity: w(2) })];
    expect(ids(sortDeals(xs as never, "active"))).toEqual(["h", "m", "q", "u"]);
  });
  it("no sort is the list order, and the input is never reordered", () => {
    expect(sortDeals(deals, undefined)).toBe(deals);
    sortDeals(deals, "amount");
    expect(ids(deals)).toEqual(["a", "b", "c", "e"]);
  });
});

describe("trackers (C-DEAL-14)", () => {
  const base = { repId: "r", name: "D", status: "open" as const, stageLabel: null, amount: 1, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
  it("the filter keeps only deals where that tracker was heard; a deal not read yet is not a match", () => {
    const ds = [{ ...base, id: "a", trackers: ["t1", "t2"] }, { ...base, id: "b", trackers: [] }, { ...base, id: "c" }];
    expect(filterDeals(ds, { tracker: "t2" }, "2026-12-13").map((d) => d.id)).toEqual(["a"]);
    expect(filterDeals(ds, {}, "2026-12-13").map((d) => d.id)).toEqual(["a", "b", "c"]);
  });
  it("the column shows only when some deal had one heard, and can be hidden", () => {
    expect(visibleColumns([], false, false, false)).not.toContain("trackers");
    expect(visibleColumns([], false, false, true)).toContain("trackers");
    expect(visibleColumns(["trackers"], false, false, true)).not.toContain("trackers");
  });
});
