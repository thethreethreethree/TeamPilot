import { describe, it, expect } from "vitest";
import { talkRecommendations, MIN_EACH } from "../talkRecommendations";

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);
const tracker = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, active: true, ...over });

describe("talkRecommendations (C-CI-75)", () => {
  // 10 sold, 10 no sale. "Pricing" came up on 8 sold and 2 lost → sold 80% with it, 20% without: talk more.
  const sold = ids("s", 10), lost = ids("l", 10);
  const hits = [...sold.slice(0, 8), ...lost.slice(0, 2)].map((sessionId) => ({ trackerId: "t1", sessionId }));
  it("recommends talking more about what goes with a sale, with the numbers it rests on", () => {
    const r = talkRecommendations({ trackers: [tracker("t1", "Pricing")], hits }, sold, lost);
    expect(r).toEqual([{ trackerId: "t1", name: "Pricing", direction: "more", soldWith: 0.8, soldWithout: 0.2, withCalls: 10, withoutCalls: 10 }]);
  });
  it("and less about what goes with no sale", () => {
    const r = talkRecommendations({ trackers: [tracker("t1", "Competition")], hits }, lost, sold);
    expect(r[0]).toMatchObject({ direction: "less", soldWith: 0.2, soldWithout: 0.8 });
  });
  it("says nothing on too few calls either side, or too small a gap", () => {
    expect(talkRecommendations({ trackers: [tracker("t1", "Pricing")], hits }, sold.slice(0, 3), lost.slice(0, 1))).toEqual([]);
    const even = [...sold.slice(0, 5), ...lost.slice(0, 5)].map((sessionId) => ({ trackerId: "t1", sessionId }));
    expect(talkRecommendations({ trackers: [tracker("t1", "Pricing")], hits: even }, sold, lost)).toEqual([]);
    expect(MIN_EACH).toBe(5);
  });
  it("a switched-off tracker gives no advice", () => {
    expect(talkRecommendations({ trackers: [tracker("t1", "Pricing", { active: false })], hits }, sold, lost)).toEqual([]);
  });
  it("a tracker limited to video calls is judged only on the calls it listens to", () => {
    const callInfo = new Map([...sold, ...lost].map((id, i) => [id, { startedAt: "2026-12-01T10:00:00Z", channel: i % 2 === 0 ? "video" : "phone" }]));
    const r = talkRecommendations({ trackers: [tracker("t1", "Pricing", { channels: ["video"] })], hits, callInfo }, sold, lost);
    // Only the video half counts: neither side reaches five calls with a hit at those numbers, or the counts shrink.
    for (const x of r) expect(x.withCalls + x.withoutCalls).toBeLessThanOrEqual(10);
  });
  // Supervisor round 81: a call the smart tracker never read is in neither group, so it can't make a "talk more" tip alone.
  it("leaves out calls a smart tracker never read, from both groups", () => {
    // Without the fix the 8 unread lost calls count "without it" and the tip reads 80% vs 20%; read-only, 2 lost remain.
    const unread = new Set(lost.slice(2));
    const r = talkRecommendations({ trackers: [tracker("t1", "Pricing", { unread })], hits }, sold, lost);
    expect(r).toEqual([]);
    const all = talkRecommendations({ trackers: [tracker("t1", "Pricing", { unread: new Set<string>() })], hits }, sold, lost);
    expect(all[0]).toMatchObject({ withoutCalls: 10 });
  });
});

