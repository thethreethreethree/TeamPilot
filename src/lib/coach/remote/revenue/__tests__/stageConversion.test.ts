import { describe, it, expect } from "vitest";
import { stageConversion } from "../stageConversion";
import { snapshotRows, snapAmount, snapDate, snapStage } from "../daily";
import { eventValue } from "../../macroMode";

/**
 * Stage conversion (13c; F23.7): of the deals that reached a stage, how many went on (a later stage or won) and how many
 * were won, in the company's stage order; a deal that never reached a stage isn't in its row. And the nightly record
 * keeps each open deal's amount, stage and close date (0413; F22.5).
 */
const ev = (id: string, label: string | null, status: string, at: string) => ({ prospect_id: id, value: { status, ...(label ? { label } : {}) }, created_at: at });
describe("stage conversion", () => {
  const list = [{ name: "Discovery", kind: "open" }, { name: "Demo", kind: "open" }, { name: "Proposal", kind: "open" }, { name: "Won", kind: "won" }];
  const events = [
    ev("a", "Discovery", "open", "2026-10-01"), ev("a", "Demo", "open", "2026-10-05"), ev("a", null, "won", "2026-10-20"),
    ev("b", "Discovery", "open", "2026-10-02"), ev("b", null, "lost", "2026-10-09"),
    ev("c", "Demo", "open", "2026-10-03"),
  ];
  it("counts reached, went on and won per stage, in the list's order", () => {
    expect(stageConversion(events, list)).toEqual([
      { stage: "Discovery", reached: 2, wentOn: 1, won: 1, pct: 50 },
      { stage: "Demo", reached: 2, wentOn: 1, won: 1, pct: 50 },
    ]);
  });
  it("without a stage list, stages go in the order they first appear", () => {
    expect(stageConversion(events, null).map((r) => r.stage)).toEqual(["Discovery", "Demo"]);
  });
});

describe("the nightly record keeps the deal's facts", () => {
  it("amount, stage and close date beside the warnings", () => {
    const rows = snapshotRows("co1", "2026-11-30", [{ id: "d1", repId: "r1", name: "D", organization: null, status: "open", stageLabel: "Demo", amount: 500, nextCallDate: "2026-12-02", closeDate: "2026-12-20", lastCallAt: null, createdAt: "2026-11-01T00:00:00Z", nextTodo: null } as never]);
    expect(rows[0]).toMatchObject({ prospect_id: "d1", amount: 500, stage_label: "Demo", close_date: "2026-12-20" });
  });
});

describe("stage order without a list, and list names", () => {
  it("orders by the earliest moment a stage was reached, whatever order the deals were read in", () => {
    const evs = [ev("x", "Demo", "open", "2026-10-09"), ev("y", "Discovery", "open", "2026-10-05"), ev("x", "Discovery", "open", "2026-10-01")];
    expect(stageConversion(evs, null).map((r) => r.stage)).toEqual(["Discovery", "Demo"]);
  });
  it("list names are trimmed and matched without case", () => {
    const evs = [ev("a", "demo", "open", "2026-10-01"), ev("a", null, "won", "2026-10-02")];
    expect(stageConversion(evs, [{ name: " Demo ", kind: "open" }, { name: "demo", kind: "open" }])).toEqual([{ stage: "Demo", reached: 1, wentOn: 1, won: 1, pct: 100 }]);
  });
});

describe("the nightly record's facts are checked before the insert (0413's limits)", () => {
  it("keeps good values", () => {
    expect(snapAmount(1e12)).toBe(1e12);
    expect(snapStage("  Demo ")).toBe("Demo");
    expect(snapDate("2028-02-29")).toBe("2028-02-29");
  });
  it("stores unknown for values the column would refuse", () => {
    expect(snapAmount(2e12)).toBeNull();
    expect(snapAmount(-1)).toBeNull();
    expect(snapAmount(Number.NaN)).toBeNull();
    expect(snapStage("x".repeat(80))).toHaveLength(60);
    expect(snapStage("   ")).toBeNull();
    expect(snapDate("2026-02-31")).toBeNull();
    expect(snapDate("2026-13-01")).toBeNull();
  });
  it("a deal's date field takes real calendar dates only", () => {
    expect(eventValue("close_date", "2026-02-31")).toBeNull();
    expect(eventValue("close_date", "2026-02-28")).toEqual({ date: "2026-02-28" });
    expect(eventValue("next_call", { date: "2026-04-31", time: "10:00" })).toBeNull();
  });
});
