import { describe, it, expect } from "vitest";
import { byQuarter, DATA_GAPS, dealRisk, forecast, forecastByMonth, MIN_CLOSED_FOR_FORECAST, withMovedDates, DEFAULT_RISK_LIMITS } from "../dealRisk";

const TODAY = "2026-11-23";
const p = (over: Partial<Parameters<typeof dealRisk>[0]> = {}) => ({
  id: "p", name: "Acme", status: "open" as const, amount: 1000, nextCallDate: "2026-11-25",
  lastCallAt: "2026-11-20T15:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: { due: "2026-12-01" }, ...over,
});

describe("dealRisk", () => {
  it("no open to-do (0494, C-DEAL-29): named, but a data gap that never changes the level; not read raises nothing", () => {
    expect(dealRisk(p({ nextTodo: null }), TODAY)).toEqual({ level: "ok", reasons: ["no_todo"] });
    expect(dealRisk(p({ nextTodo: null, nextCallDate: null }), TODAY)).toEqual({ level: "watch", reasons: ["no_next_call", "no_todo"] });
    expect(dealRisk(p({ nextTodo: undefined }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ nextTodo: { due: null } }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ nextTodo: null, status: "won" }), TODAY).reasons).toEqual([]);
    expect([...DATA_GAPS].sort()).toEqual(["no_amount", "no_todo"]);
  });
  it("a healthy deal: next call booked, recent call, no overdue to-do", () => {
    expect(dealRisk(p(), TODAY)).toEqual({ level: "ok", reasons: [] });
  });
  it("one reason → watch; two → at risk", () => {
    expect(dealRisk(p({ nextCallDate: null }), TODAY)).toEqual({ level: "watch", reasons: ["no_next_call"] });
    expect(dealRisk(p({ nextCallDate: null, nextTodo: { due: "2026-11-20" } }), TODAY).level).toBe("at_risk");
  });
  it("a booked date that passed counts only if no call happened on or after it", () => {
    expect(dealRisk(p({ nextCallDate: "2026-11-18" }), TODAY).reasons).toEqual([]); // called on the 20th
    expect(dealRisk(p({ nextCallDate: "2026-11-21" }), TODAY).reasons).toEqual(["missed_next_call"]);
  });
  it("the call is dated in the company's timezone: a 07:30 Manila call on the booked day is not a missed call", () => {
    // 2026-11-20T23:30Z is 07:30 on the 21st in Manila (UTC+8) and still the 20th in UTC.
    const early = p({ nextCallDate: "2026-11-21", lastCallAt: "2026-11-20T23:30:00Z" });
    expect(dealRisk(early, TODAY, DEFAULT_RISK_LIMITS, "Asia/Manila").reasons).not.toContain("missed_next_call");
    expect(dealRisk(early, TODAY, DEFAULT_RISK_LIMITS, "UTC").reasons).toContain("missed_next_call");
    // West of UTC the other way: 2026-11-21T03:00Z is still the 20th in New York, the day before the booked call.
    const late = p({ nextCallDate: "2026-11-21", lastCallAt: "2026-11-21T03:00:00Z" });
    expect(dealRisk(late, TODAY, DEFAULT_RISK_LIMITS, "America/New_York").reasons).toContain("missed_next_call");
    // An unset company timezone reads as UTC.
    expect(dealRisk(early, TODAY, DEFAULT_RISK_LIMITS, null).reasons).toContain("missed_next_call");
  });
  it("quiet: 21+ days since the last call; a deal never called is counted from the day it was added", () => {
    expect(dealRisk(p({ lastCallAt: "2026-10-30T12:00:00Z" }), TODAY).reasons).toContain("gone_quiet");
    expect(dealRisk(p({ lastCallAt: null, createdAt: "2026-11-15T00:00:00Z" }), TODAY).reasons).not.toContain("gone_quiet");
    expect(dealRisk(p({ lastCallAt: null, createdAt: "2026-10-30T00:00:00Z" }), TODAY).reasons).toContain("gone_quiet");
  });
  it("a deal never called follows the company's gone-quiet limit, not a fixed 14 days (2026-12-06)", () => {
    // 13 days old: under the 21-day default the words "No call or reply in 21+ days" would be false, so it isn't quiet.
    const young = p({ lastCallAt: null, createdAt: "2026-11-10T00:00:00Z" });
    expect(dealRisk(young, TODAY).reasons).not.toContain("gone_quiet");
    // A company that set 7 days hears about it at 7, like any other deal.
    expect(dealRisk(young, TODAY, { ...DEFAULT_RISK_LIMITS, quietDays: 7 }).reasons).toContain("gone_quiet");
    // One that set 60 isn't told at 44.
    expect(dealRisk(p({ lastCallAt: null, createdAt: "2026-10-10T00:00:00Z" }), TODAY, { ...DEFAULT_RISK_LIMITS, quietDays: 60 }).reasons).not.toContain("gone_quiet");
  });
  it("close date before the next booked call (0461): a warning; not once the close date has passed (that is past_close_date)", () => {
    expect(dealRisk(p({ closeDate: "2026-11-24", nextCallDate: "2026-11-25" }), TODAY).reasons).toEqual(["close_before_next_call"]);
    expect(dealRisk(p({ closeDate: "2026-11-25", nextCallDate: "2026-11-25" }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ closeDate: "2026-11-30", nextCallDate: "2026-11-25" }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ closeDate: "2026-11-20", nextCallDate: "2026-11-25" }), TODAY).reasons).toEqual(["past_close_date"]);
    expect(dealRisk(p({ closeDate: null, nextCallDate: "2026-11-25" }), TODAY).reasons).toEqual([]);
  });
  it("unhandled objection (0496, C-DEAL-24): one on a call within 30 days; older, none, or not read raises nothing", () => {
    const sig = (objections?: Array<{ category: string; at: string }>) => ({ lastTwoWayAt: "2026-11-20T00:00:00Z", pricingMentioned: true, stageEnteredAt: null, contacts: [], ...(objections ? { objections } : {}) });
    expect(dealRisk(p({ signals: sig([{ category: "price", at: "2026-11-10T10:00:00Z" }]) }), TODAY).reasons).toContain("unhandled_objection");
    expect(dealRisk(p({ signals: sig([{ category: "price", at: "2026-10-01T10:00:00Z" }]) }), TODAY).reasons).not.toContain("unhandled_objection");
    expect(dealRisk(p({ signals: sig([]) }), TODAY).reasons).not.toContain("unhandled_objection");
    expect(dealRisk(p({ signals: sig() }), TODAY).reasons).not.toContain("unhandled_objection");
  });
  it("champion quiet (0499, C-DEAL-60): calls continue but no champion on one in 21+ days; every guard holds", () => {
    const sig = (contacts: Array<{ lastOnCall: string | null; role?: string | null }>) => ({ signals: { lastTwoWayAt: "2026-11-20T15:00:00Z", pricingMentioned: true, stageEnteredAt: null, contacts: contacts.map((c) => ({ rank: "manager" as const, ...c })) } });
    // Champion last on a call 2026-10-20 (34 days); the deal's last call was 3 days ago.
    expect(dealRisk(p(sig([{ role: "champion", lastOnCall: "2026-10-20T10:00:00Z" }])), TODAY).reasons).toContain("champion_quiet");
    // Never on a call at all, on a deal with recent calls.
    expect(dealRisk(p(sig([{ role: "champion", lastOnCall: null }])), TODAY).reasons).toContain("champion_quiet");
    // On a call within 21 days → fine; one of two champions active is enough.
    expect(dealRisk(p(sig([{ role: "champion", lastOnCall: "2026-11-20T15:00:00Z" }])), TODAY).reasons).not.toContain("champion_quiet");
    expect(dealRisk(p(sig([{ role: "champion", lastOnCall: null }, { role: "champion", lastOnCall: "2026-11-20T15:00:00Z" }])), TODAY).reasons).not.toContain("champion_quiet");
    // No champion, or roles not read (before 0499) → never raised.
    expect(dealRisk(p(sig([{ role: "decision_maker", lastOnCall: null }])), TODAY).reasons).not.toContain("champion_quiet");
    expect(dealRisk(p(sig([{ lastOnCall: null }])), TODAY).reasons).not.toContain("champion_quiet");
    // No call on the deal in 21+ days → gone_quiet says it; champion_quiet doesn't pile on.
    expect(dealRisk(p({ ...sig([{ role: "champion", lastOnCall: null }]), lastCallAt: "2026-10-25T00:00:00Z" }), TODAY).reasons).not.toContain("champion_quiet");
    // A deal younger than 21 days: the champion hasn't had time.
    expect(dealRisk(p({ ...sig([{ role: "champion", lastOnCall: null }]), createdAt: "2026-11-10T00:00:00Z" }), TODAY).reasons).not.toContain("champion_quiet");
  });
  it("no reply after sent (0504, C-DEAL-35): contract sent 7+ days ago and no call or reply since; every guard holds", () => {
    // Last call 2026-11-20; sent 2026-11-21 (after it), 2 days ago → not yet; sent 2026-11-14 but called since → fine.
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-10T09:00:00Z", lastCallAt: "2026-11-09T15:00:00Z" }), TODAY).reasons).toEqual(["no_reply_after_sent"]);
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-21T09:00:00Z" }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-14T09:00:00Z" }), TODAY).reasons).toEqual([]);
    // A logged reply after it clears it too; a reply before it doesn't.
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-10T09:00:00Z", lastCallAt: "2026-11-09T15:00:00Z", lastReplyAt: "2026-11-12T08:00:00Z" }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-10T09:00:00Z", lastCallAt: "2026-11-09T15:00:00Z", lastReplyAt: "2026-11-09T16:00:00Z" }), TODAY).reasons).toEqual(["no_reply_after_sent"]);
    // Drafted or signed, or the contract not read → never raised.
    expect(dealRisk(p({ contract: "signed", contractAt: "2026-11-01T09:00:00Z", lastCallAt: "2026-10-30T15:00:00Z" }), TODAY).reasons).not.toContain("no_reply_after_sent");
    expect(dealRisk(p({ contract: "drafted", contractAt: "2026-11-01T09:00:00Z", lastCallAt: "2026-10-30T15:00:00Z" }), TODAY).reasons).not.toContain("no_reply_after_sent");
    expect(dealRisk(p({ lastCallAt: "2026-10-30T15:00:00Z" }), TODAY).reasons).not.toContain("no_reply_after_sent");
    // It counts toward the level like the others.
    expect(dealRisk(p({ contract: "sent", contractAt: "2026-11-10T09:00:00Z", lastCallAt: "2026-11-09T15:00:00Z", nextCallDate: null }), TODAY).level).toBe("at_risk");
  });
  it("competitor mentioned (0461, C-DEAL-21): named on a call within 30 days; older, none, or not read raises nothing", () => {
    const sig = (competitors?: Array<{ name: string; at: string }>) => ({ signals: { lastTwoWayAt: "2026-11-20T15:00:00Z", pricingMentioned: true, stageEnteredAt: null, contacts: [{ rank: "vp" as const, lastOnCall: "2026-11-20T15:00:00Z" }, { rank: "manager" as const, lastOnCall: null }], ...(competitors ? { competitors } : {}) } });
    expect(dealRisk(p(sig([{ name: "Acme Rival", at: "2026-11-10T10:00:00Z" }])), TODAY).reasons).toEqual(["competitor_mentioned"]);
    expect(dealRisk(p(sig([{ name: "Acme Rival", at: "2026-10-01T10:00:00Z" }])), TODAY).reasons).toEqual([]);
    expect(dealRisk(p(sig([])), TODAY).reasons).toEqual([]);
    expect(dealRisk(p(sig()), TODAY).reasons).toEqual([]);
    // It is a reason like the others: with one more, the deal is at risk.
    expect(dealRisk(p({ ...sig([{ name: "X", at: "2026-11-22T10:00:00Z" }]), nextCallDate: null }), TODAY).level).toBe("at_risk");
  });
  it("a missing amount is shown but never makes a deal at risk on its own", () => {
    expect(dealRisk(p({ amount: null }), TODAY)).toEqual({ level: "ok", reasons: ["no_amount"] });
  });
  it("a customer who cooled on the last call is a reason; with one more, the deal is at risk", () => {
    expect(dealRisk(p({ sentiment: { last: "cooling" } }), TODAY)).toEqual({ level: "watch", reasons: ["cooled"] });
    expect(dealRisk(p({ sentiment: { last: "cooling" }, nextCallDate: null }), TODAY).level).toBe("at_risk");
    expect(dealRisk(p({ sentiment: { last: "warming" } }), TODAY).reasons).toEqual([]);
  });
  it("closed deals are never at risk", () => {
    expect(dealRisk(p({ status: "won", nextCallDate: null }), TODAY)).toEqual({ level: "ok", reasons: [] });
  });
});

describe("forecast", () => {
  const atRisk = p({ id: "r", amount: 400, nextCallDate: null, nextTodo: { due: "2026-11-01" } });
  it(`no forecast number until ${MIN_CLOSED_FOR_FORECAST} deals have closed`, () => {
    const f = forecast([p(), atRisk, p({ status: "won" }), p({ status: "lost" })], TODAY);
    expect(f).toMatchObject({ openCount: 2, openAmount: 1400, closed: 2, winRate: null, expected: null, atRiskCount: 1, atRiskAmount: 400, openWithoutAtRisk: 1000 });
  });
  it("with enough closed deals, expected = open value × this pipeline's win rate", () => {
    const closed = [...Array(3)].map(() => p({ status: "won" })).concat([...Array(2)].map(() => p({ status: "lost" })));
    const f = forecast([p(), atRisk, p({ amount: null }), ...closed], TODAY);
    expect(f.winRate).toBeCloseTo(0.6);
    expect(f.expected).toBeCloseTo(1400 * 0.6);
    expect(f.unpriced).toBe(1);
  });
});

describe("expected close date (0320)", () => {
  it("a passed close date on an open deal is a reason; today or later is not; a closed deal never", () => {
    expect(dealRisk(p({ closeDate: "2026-11-22" }), TODAY).reasons).toEqual(["past_close_date"]);
    expect(dealRisk(p({ closeDate: TODAY, nextCallDate: TODAY }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ closeDate: "2026-11-01", status: "won" }), TODAY).reasons).toEqual([]);
    expect(dealRisk(p({ closeDate: "2026-11-01", nextCallDate: null }), TODAY).level).toBe("at_risk");
  });
  it("open deals by expected close month: past due kept apart, undated counted apart, expected only with enough closed deals", () => {
    const open = [
      p({ id: "a", closeDate: "2026-11-30", amount: 1000 }),
      p({ id: "b", closeDate: "2026-12-05", amount: 500 }),
      p({ id: "c", closeDate: "2026-12-20", amount: null }),
      p({ id: "d", closeDate: "2026-11-02", amount: 300 }),
      p({ id: "e", closeDate: null, amount: 700 }),
    ];
    const few = forecastByMonth(open, TODAY);
    expect(few.pastDue).toEqual({ month: "past_due", count: 1, amount: 300, unpriced: 0, expected: null });
    expect(few.months).toEqual([
      { month: "2026-11", count: 1, amount: 1000, unpriced: 0, expected: null },
      { month: "2026-12", count: 2, amount: 500, unpriced: 1, expected: null },
    ]);
    expect(few.undated).toEqual({ count: 1, amount: 700 });
    const closed = [...Array(3)].map((_, i) => p({ id: `w${i}`, status: "won" })).concat([...Array(2)].map((_, i) => p({ id: `l${i}`, status: "lost" })));
    const enough = forecastByMonth([...open, ...closed], TODAY);
    expect(enough.months[1]!.expected).toBeCloseTo(500 * 0.6);
  });
});

describe("byQuarter", () => {
  it("sums months into calendar quarters; expected stays null when unknown", () => {
    const m = (month: string, amount: number, expected: number | null) => ({ month, count: 1, amount, unpriced: 0, expected });
    expect(byQuarter([m("2026-11", 100, null), m("2026-12", 50, null), m("2027-01", 10, null)])).toEqual([
      { month: "2026-Q4", count: 2, amount: 150, unpriced: 0, expected: null },
      { month: "2027-Q1", count: 1, amount: 10, unpriced: 0, expected: null },
    ]);
    expect(byQuarter([m("2026-10", 100, 60), m("2026-12", 50, 30)])[0]!.expected).toBe(90);
  });
});

describe("withMovedDates (what-if)", () => {
  it("moves only the named deals on a copy; '' clears; the originals are untouched", () => {
    const ps = [p({ id: "a", closeDate: "2026-12-01" }), p({ id: "b", closeDate: "2026-12-05" })];
    const w = withMovedDates(ps, { a: "2027-01-10", b: "" });
    expect(w.map((x) => x.closeDate)).toEqual(["2027-01-10", null]);
    expect(ps.map((x) => x.closeDate)).toEqual(["2026-12-01", "2026-12-05"]);
  });
});

/** Revenue Phase 3a (0372; Gong F20.5): each reason fires on its fact and stays silent when the fact wasn't read. */
describe("dealRisk — Gong's warnings from rss_deal_signals", () => {
  const sig = (o: Partial<NonNullable<Parameters<typeof dealRisk>[0]["signals"]>> = {}) => ({
    lastTwoWayAt: "2026-11-20T15:00:00Z", pricingMentioned: true, stageEnteredAt: "2026-11-15T00:00:00Z",
    contacts: [{ rank: "vp" as const, lastOnCall: "2026-11-20T15:00:00Z" }, { rank: "manager" as const, lastOnCall: "2026-11-20T15:00:00Z" }], ...o,
  });
  it("no signals read → none of them fire", () => {
    expect(dealRisk(p({ closeDate: "2026-11-30" }), TODAY).reasons).toEqual([]);
  });
  it("healthy signals → none fire", () => {
    expect(dealRisk(p({ closeDate: "2026-11-30", signals: sig(), callCount: 2 }), TODAY).reasons).toEqual([]);
  });
  it("ghosted: calls happen but the customer hasn't spoken in 7+ days; no calls at all is not ghosted", () => {
    expect(dealRisk(p({ signals: sig({ lastTwoWayAt: "2026-11-10T00:00:00Z" }), callCount: 3 }), TODAY).reasons).toContain("ghosted");
    expect(dealRisk(p({ signals: sig({ lastTwoWayAt: null }), callCount: 1 }), TODAY).reasons).toContain("ghosted");
    expect(dealRisk(p({ signals: sig({ lastTwoWayAt: null }), callCount: 0 }), TODAY).reasons).not.toContain("ghosted");
  });
  it("ghosted with no two-way call yet counts from the deal's start: not on day 0, yes after 7+ days (review 2026-11-27)", () => {
    expect(dealRisk(p({ signals: sig({ lastTwoWayAt: null }), callCount: 1, createdAt: `${TODAY}T08:00:00Z` }), TODAY).reasons).not.toContain("ghosted");
    expect(dealRisk(p({ signals: sig({ lastTwoWayAt: null }), callCount: 1, createdAt: "2026-11-01T08:00:00Z" }), TODAY).reasons).toContain("ghosted");
  });
  it("few contacts once the deal has been open 14+ days", () => {
    const one = sig({ contacts: [{ rank: "vp", lastOnCall: null }] });
    expect(dealRisk(p({ signals: one }), TODAY).reasons).toContain("few_contacts");
    expect(dealRisk(p({ signals: one, createdAt: "2026-11-15T00:00:00Z" }), TODAY).reasons).not.toContain("few_contacts");
  });
  it("no power near close; an active VP prevents it; unknown titles never fire it", () => {
    const juniors = sig({ contacts: [{ rank: "manager", lastOnCall: "2026-11-20T00:00:00Z" }, { rank: "individual", lastOnCall: null }] });
    expect(dealRisk(p({ closeDate: "2026-12-10", signals: juniors }), TODAY).reasons).toContain("no_power");
    expect(dealRisk(p({ closeDate: "2026-12-10", signals: sig() }), TODAY).reasons).not.toContain("no_power");
    expect(dealRisk(p({ closeDate: "2026-12-10", signals: sig({ contacts: [{ rank: "unknown", lastOnCall: null }, { rank: "unknown", lastOnCall: null }] }) }), TODAY).reasons).not.toContain("no_power");
    expect(dealRisk(p({ closeDate: "2027-03-01", signals: juniors }), TODAY).reasons).not.toContain("no_power");
  });
  it("no pricing only within 30 days of close", () => {
    expect(dealRisk(p({ closeDate: "2026-12-10", signals: sig({ pricingMentioned: false }) }), TODAY).reasons).toContain("no_pricing");
    expect(dealRisk(p({ closeDate: "2027-03-01", signals: sig({ pricingMentioned: false }) }), TODAY).reasons).not.toContain("no_pricing");
  });
  it("stalled only past the stage's own limit", () => {
    expect(dealRisk(p({ signals: sig(), stallDays: 5 }), TODAY).reasons).toContain("stalled");
    expect(dealRisk(p({ signals: sig(), stallDays: 10 }), TODAY).reasons).not.toContain("stalled");
    expect(dealRisk(p({ signals: sig(), stallDays: null }), TODAY).reasons).not.toContain("stalled");
  });
  it("two of them make the deal at risk, like any two reasons", () => {
    expect(dealRisk(p({ closeDate: "2026-12-10", signals: sig({ pricingMentioned: false }), stallDays: 5 }), TODAY).level).toBe("at_risk");
  });
});
