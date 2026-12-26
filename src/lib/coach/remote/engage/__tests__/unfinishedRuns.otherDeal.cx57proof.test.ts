import { describe, it, expect, vi } from "vitest";

/**
 * cx57 proof: a call-outcome source key is listed only when "no other call-outcome claim of that agent in that span has a
 * run". The span is any source claim of the agent up to OUTCOME_PAIR_MS (60 s) before the day key, on ANY deal and with
 * ANY outcome. An Engage power-dial session ends calls on different deals seconds apart, so one saved run on deal A
 * hides a run on deal B that took both of its claims (its own day key, outcome:d:dB:…) and was cut off before saving:
 * the exact case the list exists for. The day key names its deal and outcome, and an outcome:s: key names its outcome,
 * so the two runs are told apart by what the keys already hold. FAILS today.
 */
vi.mock("server-only", () => ({}));
import { outcomeDayKey, outcomeFireKey } from "../agents";
import { unfinishedRuns, type Claim } from "../unfinishedRuns";

const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const NOW = T0 + 60 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const c = (fire_key: string, ms: number, agent_id = "a1"): Claim => ({ agent_id, fire_key, created_at: iso(ms) });

describe("cx57: unfinished call-outcome runs on two deals a few seconds apart", () => {
  it("deal B's run, which took both its claims and saved nothing, is listed even though deal A's run 10 s earlier saved", () => {
    // Deal A: dial ended "no_answer"; its run took both claims and saved its row.
    const sA = c(outcomeFireKey({ sessionId: "sessA", outcome: "no_answer" }), T0);
    const dA = c(outcomeDayKey("dealA", "no_answer", "2026-12-20"), T0 + 50);
    // Deal B, 10 s later: dial ended "sold"; its run took both claims and was cut off before saving.
    const sB = c(outcomeFireKey({ sessionId: "sessB", outcome: "sold" }), T0 + 10_000);
    const dB = c(outcomeDayKey("dealB", "sold", "2026-12-20"), T0 + 10_050);
    const finished = new Set([`a1|${sA.fire_key}`]);
    expect(unfinishedRuns([sA, dA, sB, dB], finished, NOW)).toEqual([{ agent_id: "a1", created_at: sB.created_at }]);
  });

  it("control: with deal A's claims absent, deal B's run is listed", () => {
    const sB = c(outcomeFireKey({ sessionId: "sessB", outcome: "sold" }), T0 + 10_000);
    const dB = c(outcomeDayKey("dealB", "sold", "2026-12-20"), T0 + 10_050);
    expect(unfinishedRuns([sB, dB], new Set(), NOW)).toEqual([{ agent_id: "a1", created_at: sB.created_at }]);
  });
});
