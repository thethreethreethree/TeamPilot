import { describe, it, expect } from "vitest";
import { remoteActivityKpis } from "../aggregate";
import { closeRate } from "@/lib/coach/remote/profile";

/**
 * The Remote Sales board's activity figures (Moses's revisions, 2026-12-23). The manager's board and the rep's own Profile
 * must give one rep one close rate, so this pins the board's rule to the Profile's (remote/profile.ts closeRate).
 */
describe("remoteActivityKpis", () => {
  const calls = [{ outcome: "sold" }, { outcome: "no_sale" }, { outcome: "sold" }, { outcome: "follow_up" }, {}, {}];
  it("presentations are scored calls; sold are calls marked sold; close rate is sold of those with an outcome", () => {
    const k = remoteActivityKpis(calls);
    expect(k.presentations).toBe(6);
    expect(k.sold).toBe(2);
    expect(k.withOutcome).toBe(4);
    expect(k.closeRate).toBe(0.5);
  });
  it("matches the rep Profile's close rate for the same calls", () => {
    const k = remoteActivityKpis(calls);
    expect(k.closeRate).toBeCloseTo(closeRate({ sold: k.sold, withOutcome: k.withOutcome! })!, 3);
  });
  it("no outcome on any call is no close rate (null), not 0%; doors are 0 with no door rate", () => {
    const k = remoteActivityKpis([{}, {}]);
    expect(k.closeRate).toBeNull();
    expect(k.doorsKnocked).toBe(0);
    expect(k.doorToPresentationRate).toBeNull();
    expect(remoteActivityKpis([]).presentations).toBe(0);
  });
});
