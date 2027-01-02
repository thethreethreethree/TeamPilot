import { describe, it, expect } from "vitest";
import { playEffectiveness, type PlayMessage, type SalesPlay } from "../salesPlays";
import { computeAdoption, type AdoptionCall } from "../adoption";

// Cross-exam round 78: playReports.ts hands playEffectiveness the tracker ROW, which still carries `active` (TrackerRow). The round-77
// tests build messages without `active`, so restoring the old heardAny branch (`m.active === false && !m.deactivated_at`)
// passes every one of them. A row exactly as playReports reads it pins the fix.
const play: SalesPlay = { id: "p1", name: "P", why: null, trackerIds: ["t1"], repIds: null, startsOn: "2027-01-01", endsOn: null, createdAt: "2027-01-01T00:00:00Z", stoppedAt: null };
const legacy = { id: "t1", name: "t1", created_at: "2026-12-01T00:00:00Z", deactivated_at: null, kind: "keyword", active: false, draft: false } as PlayMessage;
const c: AdoptionCall = { sessionId: "s1", repId: "r1", startedAt: "2027-01-02T10:00:00Z", version: 2 };
const hitsV1 = new Map([["t1", [{ sessionId: "s1", version: 1 }]]]);

describe("a switched-off row as playReports reads it (active false, no deactivated_at)", () => {
  it("is judged on the call's current version, as its own adoption is", () => {
    const p = playEffectiveness(play, [legacy], [c], hitsV1);
    const a = computeAdoption(legacy.created_at, [c], hitsV1.get("t1")!, { until: null });
    expect(p.ran).toBe(0);
    expect(p.messages[0]!.said).toBe(a.said);
  });
});
