import { describe, it, expect } from "vitest";
import { MIN_AT_LEVEL, MIN_CLOSED, oddsFor, oddsSentence, oddsTable } from "../dealOdds";

/** How deals like this end (0480; C-ENG-28): this team's closed deals by their last nightly level; nothing until enough. */
const closed = (n: number, status: "won" | "lost", level: string, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ deal: { id: `${status}-${level}-${from + i}`, status }, last: { prospect_id: `${status}-${level}-${from + i}`, level } }));
const table = (...groups: Array<ReturnType<typeof closed>>) => {
  const all = groups.flat();
  return oddsTable(all.map((x) => x.deal), all.map((x) => x.last));
};

describe("oddsTable", () => {
  it("counts closed deals by the last level they read; open deals and deals with no record are left out", () => {
    const t = oddsTable(
      [{ id: "a", status: "won" }, { id: "b", status: "lost" }, { id: "c", status: "open" }, { id: "d", status: "won" }, { id: "e", status: "lost" }],
      [{ prospect_id: "a", level: "watch" }, { prospect_id: "b", level: "at_risk" }, { prospect_id: "c", level: "ok" }, { prospect_id: "e", level: "bogus" }],
    );
    expect(t).toEqual({ closed: 2, byLevel: { at_risk: { won: 0, lost: 1 }, watch: { won: 1, lost: 0 }, ok: { won: 0, lost: 0 } } });
  });
});

describe("oddsFor", () => {
  it("the thresholds", () => {
    expect(MIN_CLOSED).toBe(10);
    expect(MIN_AT_LEVEL).toBe(5);
  });
  it("enough history: the smoothed share won at the deal's level", () => {
    const t = table(closed(6, "won", "ok"), closed(2, "lost", "ok"), closed(1, "won", "at_risk"), closed(5, "lost", "at_risk"));
    expect(oddsFor(t, "ok")).toEqual({ pct: 70, won: 6, closed: 8 }); // (6+1)/(8+2)
    expect(oddsFor(t, "at_risk")).toEqual({ pct: 25, won: 1, closed: 6 }); // (1+1)/(6+2)
  });
  it("a perfect record never reads as certain", () => {
    const t = table(closed(10, "won", "ok"));
    expect(oddsFor(t, "ok")).toMatchObject({ pct: 92 });
  });
  it("not enough: fewer than 10 closed overall, or fewer than 5 at the level — with the counts", () => {
    expect(oddsFor(table(closed(5, "won", "ok"), closed(4, "lost", "ok")), "ok")).toEqual({ pct: null, closed: 9, atLevel: 9 });
    expect(oddsFor(table(closed(10, "won", "ok"), closed(4, "lost", "watch")), "watch")).toEqual({ pct: null, closed: 14, atLevel: 4 });
  });
});

describe("oddsSentence", () => {
  it("says the number with its evidence, or what's missing", () => {
    expect(oddsSentence({ pct: 70, won: 6, closed: 8 }, "ok")).toBe("About 70% likely to be won: of 8 closed deals that last read no warnings, 6 were won.");
    expect(oddsSentence({ pct: null, closed: 3, atLevel: 1 }, "at_risk")).toMatch(/^Not enough closed deals yet .* \(3 so far\) and 5 that last read At risk \(1 so far\)\.$/);
  });
});
