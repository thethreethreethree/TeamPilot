import { describe, it, expect } from "vitest";
import { dealAdoption, MIN_CLOSED_FOR_RATE } from "../adoption";
import { BOARD_RECIPES, sameFilters, filterDeals } from "../revenue/dealBoard";

/**
 * RSS Phase 17 (Gong F18.1, F18.2, F18.5, F20.13): adoption by deal — a deal counts once, said if any counted call said
 * it; win rate said vs not, only with enough closed deals each side; ready-made views are plain board filters.
 */
const call = (sessionId: string, at = "2026-11-20T10:00:00Z") => ({ sessionId, repId: "r1", startedAt: at, version: 1, channel: "phone" });
describe("adoption by deal", () => {
  it("a deal with three calls counts once, said if any of them said it; calls on no deal are left out", () => {
    const dealOf = new Map([["c1", "d1"], ["c2", "d1"], ["c3", "d1"], ["c4", "d2"]]);
    const r = dealAdoption("2026-11-01T00:00:00Z", [call("c1"), call("c2"), call("c3"), call("c4"), call("loose")], [{ sessionId: "c2", version: 1 }], {}, dealOf, new Map());
    expect({ deals: r.deals, said: r.said, rate: r.rate }).toEqual({ deals: 2, said: 1, rate: 0.5 });
  });
  it("names the deals on each side (C-ENAB-32)", () => {
    const dealOf = new Map([["c1", "d1"], ["c2", "d1"], ["c4", "d2"]]);
    const r = dealAdoption("2026-11-01T00:00:00Z", [call("c1"), call("c2"), call("c4")], [{ sessionId: "c2", version: 1 }], {}, dealOf, new Map());
    expect({ saidIn: r.saidIn, notIn: r.notIn }).toEqual({ saidIn: ["d1"], notIn: ["d2"] });
  });
  it("calls before the tracker started, or outside its call types, don't count", () => {
    const r = dealAdoption("2026-11-15T00:00:00Z", [call("c1", "2026-11-10T10:00:00Z"), { ...call("c2"), channel: "video" }], [], { channels: ["phone"] }, new Map([["c1", "d1"], ["c2", "d2"]]), new Map());
    expect(r.deals).toBe(0);
  });
  it("win rate said vs not: closed deals only, shown once each side has enough", () => {
    const calls: ReturnType<typeof call>[] = [];
    const dealOf = new Map<string, string>();
    const statusOf = new Map<string, string>();
    const hits: Array<{ sessionId: string; version: number }> = [];
    // 8 closed deals where it was said (6 won), 4 where it wasn't (1 won), 3 open.
    const add = (id: string, said: boolean, status: string) => {
      calls.push(call(id));
      dealOf.set(id, `d-${id}`);
      statusOf.set(`d-${id}`, status);
      if (said) hits.push({ sessionId: id, version: 1 });
    };
    for (let i = 0; i < 8; i++) add(`s${i}`, true, i < 6 ? "won" : "lost");
    for (let i = 0; i < 4; i++) add(`n${i}`, false, i < 1 ? "won" : "lost");
    for (let i = 0; i < 3; i++) add(`o${i}`, true, "open");
    const r = dealAdoption("2026-11-01T00:00:00Z", calls, hits, {}, dealOf, statusOf);
    expect(r.outcomes).toMatchObject({ saidClosed: 8, saidWon: 6, notClosed: 4, notWon: 1, saidWinRate: 0.75, notWinRate: null });
    expect(MIN_CLOSED_FOR_RATE).toBe(5);
  });
});

describe("ready-made deal-board views", () => {
  it("each is the board's own filters; picking one matches whatever the key order", () => {
    for (const r of BOARD_RECIPES) expect(Object.keys(r.filters).every((k) => ["status", "stage", "close", "accountId", "risk", "category", "dealType", "q"].includes(k))).toBe(true);
    expect(sameFilters({ risk: "at_risk", status: "open" }, { status: "open", risk: "at_risk", q: "" })).toBe(true);
    expect(sameFilters({ status: "open" }, { status: "won" })).toBe(false);
  });
  it("'Closing this month' keeps open deals closing this month", () => {
    const recipe = BOARD_RECIPES.find((r) => r.id === "closing-this-month")!;
    const deal = (id: string, status: "open" | "won" | "lost", closeDate: string | null) => ({ id, repId: "r1", name: id, status, stageLabel: null, amount: 100, closeDate, nextCallDate: null, lastCallAt: null, createdAt: "2026-11-01T00:00:00Z" });
    const deals = [deal("this", "open", "2026-11-28"), deal("next", "open", "2026-12-03"), deal("won", "won", "2026-11-20"), deal("none", "open", null)];
    expect(filterDeals(deals as never, recipe.filters, "2026-11-30").map((d) => d.id)).toEqual(["this"]);
  });
});

describe("review 2026-12-01: a call after the deal closed", () => {
  it("doesn't count toward 'said' in the outcome comparison (an onboarding call on a won deal)", () => {
    const calls = [call("pre", "2026-11-02T10:00:00Z"), call("post", "2026-11-10T10:00:00Z")];
    const dealOf = new Map([["pre", "d1"], ["post", "d1"]]);
    const r = dealAdoption("2026-11-01T00:00:00Z", calls, [{ sessionId: "post", version: 1 }], {}, dealOf, new Map([["d1", "won"]]), new Map([["d1", "2026-11-05T00:00:00Z"]]));
    expect(r.said).toBe(1); // the share of deals still counts it said
    expect(r.outcomes).toMatchObject({ saidClosed: 0, notClosed: 1, notWon: 1 });
  });
});
