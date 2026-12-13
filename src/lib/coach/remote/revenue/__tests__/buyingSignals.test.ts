import { describe, it, expect } from "vitest";
import { buyingSignals, buyingSignalWords, BUYING_SIGNALS } from "../buyingSignals";
import { dealRisk, DEFAULT_RISK_LIMITS } from "../../dealRisk";

const TODAY = "2026-11-23";
const p = (over: Partial<Parameters<typeof dealRisk>[0]> = {}): Parameters<typeof dealRisk>[0] => ({
  id: "p", name: "Acme", status: "open", amount: 1000, nextCallDate: "2026-11-25", lastCallAt: "2026-11-20T15:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: { due: "2026-12-01" }, ...over,
});
const sig = (over: Record<string, unknown> = {}) => ({ signals: { lastTwoWayAt: null, pricingMentioned: false, stageEnteredAt: null, contacts: [], ...over } }) as Partial<Parameters<typeof dealRisk>[0]>;

describe("buyingSignals (C-DEAL-49)", () => {
  it("a booked, recently contacted deal: those two signals; the negatives are dealRisk's own reasons", () => {
    const r = buyingSignals(p(), TODAY);
    expect(r.positive).toEqual(["next_call_booked", "recent_contact"]);
    const cool = p({ sentiment: { last: "cooling" }, nextCallDate: null });
    expect(buyingSignals(cool, TODAY).negative).toEqual(dealRisk(cool, TODAY).reasons);
    expect(buyingSignals(cool, TODAY).level).toBe(dealRisk(cool, TODAY).level);
  });
  it("each signal from its fact: warming, pricing, power on a recent call, an active champion, the contract", () => {
    const r = buyingSignals(p({
      sentiment: { last: "warming" }, contract: "signed",
      ...sig({ pricingMentioned: true, contacts: [{ rank: "vp", lastOnCall: "2026-11-20T00:00:00Z" }, { rank: "individual", lastOnCall: "2026-11-18T00:00:00Z", role: "champion" }] }),
    }), TODAY);
    expect(r.positive).toEqual(["warming", "next_call_booked", "recent_contact", "pricing_discussed", "power_engaged", "champion_active", "contract_signed"]);
  });
  it("stale or unread facts raise nothing: an old power contact, a quiet champion, a passed call date, no signals read", () => {
    const r = buyingSignals(p({
      nextCallDate: "2026-11-20", lastCallAt: "2026-09-01T00:00:00Z",
      ...sig({ contacts: [{ rank: "c_level", lastOnCall: "2026-09-01T00:00:00Z" }, { rank: "manager", lastOnCall: "2026-10-01T00:00:00Z", role: "champion" }] }),
    }), TODAY);
    expect(r.positive).toEqual([]);
    expect(buyingSignals(p({ nextCallDate: null, lastCallAt: null, createdAt: "2026-01-01T00:00:00Z" }), TODAY).positive).toEqual([]);
  });
  it("a customer reply counts as recent contact; the company limit decides recent", () => {
    const d = p({ nextCallDate: null, lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: "2026-11-15T00:00:00Z" });
    expect(buyingSignals(d, TODAY).positive).toContain("recent_contact");
    expect(buyingSignals(d, TODAY, { ...DEFAULT_RISK_LIMITS, quietDays: 3 }).positive).not.toContain("recent_contact");
  });
  it("a closed deal has no signals; every signal has words naming the company limit", () => {
    expect(buyingSignals(p({ status: "won", sentiment: { last: "warming" } }), TODAY)).toMatchObject({ positive: [], negative: [] });
    const w = buyingSignalWords({ ...DEFAULT_RISK_LIMITS, quietDays: 9 });
    expect(BUYING_SIGNALS.every((k) => w[k].length > 0)).toBe(true);
    expect(w.recent_contact).toContain("9 days");
  });
});
