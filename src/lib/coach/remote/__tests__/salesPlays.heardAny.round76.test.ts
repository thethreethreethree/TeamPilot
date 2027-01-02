import { describe, it, expect } from "vitest";
import { playEffectiveness, type PlayMessage, type SalesPlay } from "../salesPlays";
import { computeAdoption, type AdoptionCall } from "../adoption";

// Cross-exam round 76: a message switched off after a call started is re-matched on a repaired transcript by both scans (0621),
// so its hit on the OLD version is stale once v2 is scanned and doesn't say it. The play counts the stale v1 hit
// (heardAny); the message's own adoption (current version only) says not said. Same call, two answers (§2.2 / A21).
const play: SalesPlay = { id: "p1", name: "P", why: null, trackerIds: ["t1"], repIds: null, startsOn: "2027-01-01", endsOn: null, createdAt: "2027-01-01T00:00:00Z", stoppedAt: null };
const t1: PlayMessage = { id: "t1", name: "t1", created_at: "2026-12-01T00:00:00Z", deactivated_at: "2027-01-03T00:00:00Z", active: false, kind: "smart" };
const c: AdoptionCall = { sessionId: "s1", repId: "r1", startedAt: "2027-01-02T10:00:00Z", version: 2 };
const hitsV1 = new Map([["t1", [{ sessionId: "s1", version: 1 }]]]);

describe("cross-exam round 76: switched-off message: play vs its own adoption vs coverage", () => {
  it("the play and the message's adoption agree on whether it was said on the call's current transcript", () => {
    const p = playEffectiveness(play, [t1], [c], hitsV1);
    const a = computeAdoption(t1.created_at, [c], hitsV1.get("t1")!, { until: t1.deactivated_at });
    expect({ play: p.messages[0]!.said, adoption: a.said }).toEqual({ play: a.said, adoption: a.said });
  });
});
