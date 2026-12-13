import { coverageShare, type CoverageInput } from "./coverageShare";

/**
 * "Talk more / talk less about X" (gap C-CI-75; Gong Team Recommendations). For each tracker: of the period's calls with
 * a decided outcome (sold, or no sale), how often a call SOLD when the tracker came up, against when it didn't.
 *
 * Computed by running coverageShare once over the sold calls and once over the no-sale calls — the same rule the
 * coverage card uses, so a tracker's dates, call types and stages bound both sides exactly as they bound its share
 * (§2.2: consumed, not re-derived).
 *
 * HONESTY (§3.5): this is a pattern in the team's own calls, not proof of cause. A recommendation needs MIN_EACH
 * decided calls on both sides and a gap of at least MIN_GAP in the sale rate; otherwise nothing is said. The screen
 * prints the numbers it rests on, and says it is a pattern.
 */
export const MIN_EACH = 5;
export const MIN_GAP = 0.15;
export const TOP = 5;

export type TalkRecommendation = {
  trackerId: string;
  name: string;
  direction: "more" | "less";
  /** Sale rate on calls where it came up, and on calls where it didn't, 0–1. */
  soldWith: number;
  soldWithout: number;
  withCalls: number;
  withoutCalls: number;
};

export function talkRecommendations(
  input: Omit<CoverageInput, "callIds" | "intel">,
  soldIds: string[],
  noSaleIds: string[],
): TalkRecommendation[] {
  // Active trackers only: coverageShare lists an active tracker on both sides (0% is an answer), so every count below
  // has its pair; a switched-off one would appear only where it fired, and advice about it would be advice nobody hears.
  const base = { ...input, trackers: input.trackers.filter((t) => t.active), intel: [] };
  const sold = coverageShare({ ...base, callIds: soldIds }).trackers;
  const lost = new Map(coverageShare({ ...base, callIds: noSaleIds }).trackers.map((t) => [t.id, t]));
  const out: TalkRecommendation[] = [];
  for (const s of sold) {
    const l = lost.get(s.id);
    if (!l) continue;
    const lostWith = l.calls;
    const lostOf = l.of;
    const withCalls = s.calls + lostWith;
    const withoutCalls = s.of - s.calls + (lostOf - lostWith);
    if (withCalls < MIN_EACH || withoutCalls < MIN_EACH) continue;
    const soldWith = s.calls / withCalls;
    const soldWithout = (s.of - s.calls) / withoutCalls;
    if (Math.abs(soldWith - soldWithout) < MIN_GAP) continue;
    out.push({ trackerId: s.id, name: s.name, direction: soldWith > soldWithout ? "more" : "less", soldWith, soldWithout, withCalls, withoutCalls });
  }
  return out.sort((a, b) => Math.abs(b.soldWith - b.soldWithout) - Math.abs(a.soldWith - a.soldWithout) || a.name.localeCompare(b.name)).slice(0, TOP);
}
