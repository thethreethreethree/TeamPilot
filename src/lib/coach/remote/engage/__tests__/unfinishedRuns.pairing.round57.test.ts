import { describe, it, expect, vi } from "vitest";

/** Cross-exam round 57: each day claim takes its own first key, by outcome, so runs on two deals seconds apart are told apart. */
vi.mock("server-only", () => ({}));
import { outcomeDayKey, outcomeFireKey } from "../agents";
import { unfinishedRuns, type Claim } from "../unfinishedRuns";

const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const NOW = T0 + 60 * 60_000;
const c = (fire_key: string, ms: number, agent_id = "a1"): Claim => ({ agent_id, fire_key, created_at: new Date(ms).toISOString() });
const s = (sess: string, outcome: string, ms: number) => c(outcomeFireKey({ sessionId: sess, outcome }), ms);
const d = (deal: string, outcome: string, ms: number) => c(outcomeDayKey(deal, outcome, "2026-12-20"), ms);

describe("unfinishedRuns call-outcome pairing", () => {
  it("same outcome on two deals: the saved run on deal A doesn't hide deal B's cut-off run", () => {
    const sA = s("sessA", "sold", T0), dA = d("dealA", "sold", T0 + 40), sB = s("sessB", "sold", T0 + 8_000), dB = d("dealB", "sold", T0 + 8_040);
    expect(unfinishedRuns([sA, dA, sB, dB], new Set([`a1|${sA.fire_key}`]), NOW)).toEqual([{ agent_id: "a1", created_at: sB.created_at }]);
  });

  it("a first key whose outcome differs from the day claim's isn't its partner, so a run that lost its day claim isn't listed", () => {
    const lost = s("sessX", "no_answer", T0); // took its first key, lost the day claim, saved nothing by design
    const sR = s("sessR", "sold", T0 + 1_000), dR = d("dealR", "sold", T0 + 1_030); // a run that saved
    expect(unfinishedRuns([lost, sR, dR], new Set([`a1|${sR.fire_key}`]), NOW)).toEqual([]);
  });

  it("a saved first key is taken before a newer unsaved one, so a run that lost its day claim between them isn't listed", () => {
    const sR = s("sessR", "sold", T0), lost = s("sessL", "sold", T0 + 2), dR = d("dealR", "sold", T0 + 5);
    expect(unfinishedRuns([sR, lost, dR], new Set([`a1|${sR.fire_key}`]), NOW)).toEqual([]);
  });

  it("with nothing saved, the day claim's partner is the first key of its own outcome, not a newer one of another", () => {
    const sR = s("sessR", "sold", T0), other = s("sessO", "no_answer", T0 + 2), dR = d("dealR", "sold", T0 + 5);
    expect(unfinishedRuns([sR, other, dR], new Set(), NOW)).toEqual([{ agent_id: "a1", created_at: sR.created_at }]);
  });

  it("an activity key (outcome:a:, no outcome named) still pairs with a day claim", () => {
    const a = c(outcomeFireKey({ activityId: "act1" }), T0), dA = d("dealA", "sold", T0 + 20);
    expect(unfinishedRuns([a, dA], new Set(), NOW)).toEqual([{ agent_id: "a1", created_at: a.created_at }]);
  });
});
