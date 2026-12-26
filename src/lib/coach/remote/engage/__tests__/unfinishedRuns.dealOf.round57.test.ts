import { describe, it, expect, vi } from "vitest";

/** Review round 57: an unfinished run names its deal when its fire key carries one, so the card can point there. */
vi.mock("server-only", () => ({}));
import { dealCreatedFireKey, callLinkedFireKey, contactAddedFireKey, collateralOpenFireKey, commentTagFireKey, outcomeFireKey } from "../agents";
import { closeFireKey, quietFireKey, nextCallFireKey } from "../../revenue/daily";
import { dealOfKey, unfinishedRuns } from "../unfinishedRuns";

const D = "11111111-1111-4111-8111-111111111111";
describe("dealOfKey", () => {
  it("reads the deal from every key that carries one", () => {
    for (const k of [dealCreatedFireKey(D), callLinkedFireKey(D, "s1"), contactAddedFireKey(D, "c1"), closeFireKey(D, "2026-12-30", 7), quietFireKey(D, null), nextCallFireKey(D, "2026-12-27"), `change:${D}:stage:none:won`]) expect(dealOfKey(k)).toBe(D);
  });
  it("names no deal for keys without one, or with something that isn't an id", () => {
    for (const k of [collateralOpenFireKey(D), commentTagFireKey(D, "x"), outcomeFireKey({ sessionId: D, outcome: "sold" }), "created:d1", "approve:7"]) expect(dealOfKey(k)).toBeNull();
  });
  it("unfinishedRuns carries the deal on the line", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    const claim = { agent_id: "a1", fire_key: dealCreatedFireKey(D), created_at: "2026-12-20T10:00:00.000Z" };
    expect(unfinishedRuns([claim], new Set(), now)).toEqual([{ agent_id: "a1", created_at: claim.created_at, deal_id: D }]);
  });
});
