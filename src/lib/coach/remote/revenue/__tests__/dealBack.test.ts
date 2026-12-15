import { describe, it, expect } from "vitest";
import { DEFAULT_RISK_LIMITS } from "../../dealRisk";
import { dealsBack, newestPerDeal } from "../dealBack";

/**
 * "Is back" (0481, C-ENG-50). Pinned: back only when the newest earlier snapshot said gone quiet, today's verdict no
 * longer does, AND a contact came on or after that snapshot — a raised quiet limit alone is not a customer coming back.
 */
const DAY = "2026-12-13";
const deal = (id: string, o: Record<string, unknown> = {}) => ({ id, repId: "r1", status: "open", amount: 100, nextCallDate: "2026-12-20", closeDate: null, lastCallAt: "2026-10-01T00:00:00Z", lastReplyAt: null, createdAt: "2026-09-01T00:00:00Z", nextTodo: null, ...o }) as never;
const quiet = (id: string, day = "2026-12-12") => ({ prospect_id: id, day, reasons: ["gone_quiet"] });

describe("newestPerDeal", () => {
  it("keeps each deal's newest row", () => {
    const m = newestPerDeal([quiet("a", "2026-12-10"), { prospect_id: "a", day: "2026-12-12", reasons: [] }, quiet("b", "2026-12-11")]);
    expect(m.get("a")).toEqual({ day: "2026-12-12", reasons: [] });
    expect(m.get("b")?.reasons).toEqual(["gone_quiet"]);
  });
});

describe("dealsBack", () => {
  const prior = newestPerDeal([quiet("reply"), quiet("call"), quiet("still"), quiet("limit"), quiet("won"), { prospect_id: "fine", day: "2026-12-12", reasons: [] }]);
  it("a reply or a call after the quiet snapshot brings a deal back; the contact is returned", () => {
    const deals = [deal("reply", { lastReplyAt: `${DAY}T09:00:00Z` }), deal("call", { lastCallAt: "2026-12-12T15:00:00Z" })];
    expect(dealsBack(deals, prior, DAY, DEFAULT_RISK_LIMITS).map((b) => [(b.deal as { id: string }).id, b.backAt])).toEqual([["reply", `${DAY}T09:00:00Z`], ["call", "2026-12-12T15:00:00Z"]]);
  });
  it("still quiet, closed, never seen quiet, or no snapshot: not back", () => {
    const deals = [deal("still"), deal("won", { status: "won", lastReplyAt: `${DAY}T09:00:00Z` }), deal("fine", { lastReplyAt: `${DAY}T09:00:00Z` }), deal("new", { lastReplyAt: `${DAY}T09:00:00Z` })];
    expect(dealsBack(deals, prior, DAY, DEFAULT_RISK_LIMITS)).toEqual([]);
  });
  it("the contact's day is the company's: a 07:00 Manila reply on the snapshot day brings the deal back", () => {
    // 2026-12-11T23:00Z is 07:00 on 12 Dec in Manila — the quiet snapshot's day — and still 11 Dec in UTC.
    const early = [deal("reply", { lastReplyAt: "2026-12-11T23:00:00Z" })];
    expect(dealsBack(early, prior, DAY, DEFAULT_RISK_LIMITS, "Asia/Manila").map((b) => (b.deal as { id: string }).id)).toEqual(["reply"]);
    expect(dealsBack(early, prior, DAY, DEFAULT_RISK_LIMITS, "UTC")).toEqual([]);
  });
  it("a raised quiet limit clears gone quiet with no new contact: nobody is told", () => {
    const limits = { ...DEFAULT_RISK_LIMITS, quietDays: 365 };
    expect(dealsBack([deal("limit")], prior, DAY, limits)).toEqual([]);
  });
  it("a snapshot from today is not an earlier day", () => {
    expect(dealsBack([deal("x", { lastReplyAt: `${DAY}T09:00:00Z` })], newestPerDeal([quiet("x", DAY)]), DAY, DEFAULT_RISK_LIMITS)).toEqual([]);
  });
});
