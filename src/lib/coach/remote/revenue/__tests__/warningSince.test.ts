import { describe, it, expect } from "vitest";
import { warningSince } from "../warningSince";

/** R17a: how long each current warning has been on the nightly record — only what the snapshots show. */
const T = "2026-12-06";
const snap = (day: string, ...reasons: string[]) => ({ day, reasons });

describe("warningSince", () => {
  it("allowed: a run of consecutive nights gives its first night; a warning not in last night's snapshot is new today", () => {
    const s = [snap("2026-12-05", "gone_quiet", "no_next_call"), snap("2026-12-04", "gone_quiet"), snap("2026-12-03", "gone_quiet"), snap("2026-12-02")];
    expect(warningSince(["gone_quiet", "no_next_call", "overdue_todo"], s, T)).toEqual({
      gone_quiet: { kind: "since", day: "2026-12-03" },
      no_next_call: { kind: "since", day: "2026-12-05" },
      overdue_todo: { kind: "new_today" },
    });
  });
  it("refused: a missing night ends the run — never claimed across a gap; a cleared-then-back warning counts from its return", () => {
    const gap = [snap("2026-12-05", "gone_quiet"), snap("2026-12-03", "gone_quiet")];
    expect(warningSince(["gone_quiet"], gap, T).gone_quiet).toEqual({ kind: "since", day: "2026-12-05" });
    const back = [snap("2026-12-05", "stalled"), snap("2026-12-04"), snap("2026-12-03", "stalled")];
    expect(warningSince(["stalled"], back, T).stalled).toEqual({ kind: "since", day: "2026-12-05" });
  });
  it("refused: a stale or empty record claims nothing", () => {
    expect(warningSince(["gone_quiet"], [snap("2026-12-03", "gone_quiet")], T).gone_quiet).toBeNull();
    expect(warningSince(["gone_quiet"], [], T).gone_quiet).toBeNull();
  });
  it("today's own snapshot counts as the newest; month and year boundaries walk back correctly", () => {
    expect(warningSince(["cooled"], [snap("2026-12-06", "cooled"), snap("2026-12-05", "cooled")], T).cooled).toEqual({ kind: "since", day: "2026-12-05" });
    const jan = [snap("2027-01-01", "cooled"), snap("2026-12-31", "cooled"), snap("2026-12-30", "cooled")];
    expect(warningSince(["cooled"], jan, "2027-01-02").cooled).toEqual({ kind: "since", day: "2026-12-30" });
  });
});
