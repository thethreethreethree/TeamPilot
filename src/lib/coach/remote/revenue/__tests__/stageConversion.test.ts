import { describe, it, expect } from "vitest";
import { stageConversion } from "../stageConversion";
import { snapshotRows } from "../daily";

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
