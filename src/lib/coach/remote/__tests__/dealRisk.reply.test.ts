import { describe, it, expect } from "vitest";
import { dealRisk, lastContactAt, riskWords } from "../dealRisk";

/**
 * "Gone quiet" counts the customer's replies logged by other tools (0439): an email or message received, or a meeting
 * held, keeps a deal from reading quiet like a call does. Without a reply (or unread), calls alone decide, as before.
 */
const TODAY = "2026-11-23";
const p = (over: Partial<Parameters<typeof dealRisk>[0]> = {}) => ({
  id: "p", name: "Acme", status: "open" as const, amount: 1000, nextCallDate: "2026-11-25",
  lastCallAt: "2026-10-01T15:00:00Z", createdAt: "2026-09-01T00:00:00Z", nextTodo: null, ...over,
});

describe("gone quiet · replies (0439)", () => {
  it("a recent reply keeps a deal with an old call from reading quiet", () => {
    expect(dealRisk(p(), TODAY).reasons).toContain("gone_quiet");
    expect(dealRisk(p({ lastReplyAt: "2026-11-20T09:00:00Z" }), TODAY).reasons).not.toContain("gone_quiet");
  });
  it("an old reply doesn't, and a deal with no call but a recent reply isn't quiet either", () => {
    expect(dealRisk(p({ lastReplyAt: "2026-10-05T09:00:00Z" }), TODAY).reasons).toContain("gone_quiet");
    expect(dealRisk(p({ lastCallAt: null, lastReplyAt: "2026-11-21T09:00:00Z" }), TODAY).reasons).not.toContain("gone_quiet");
  });
  it("unread or null reply = calls only, as before", () => {
    expect(dealRisk(p({ lastReplyAt: null }), TODAY).reasons).toEqual(dealRisk(p(), TODAY).reasons);
  });
  it("lastContactAt is the later of the two, whichever is missing", () => {
    expect(lastContactAt({ lastCallAt: "2026-11-01T00:00:00Z", lastReplyAt: "2026-11-02T00:00:00Z" })).toBe("2026-11-02T00:00:00Z");
    expect(lastContactAt({ lastCallAt: "2026-11-03T00:00:00Z", lastReplyAt: "2026-11-02T00:00:00Z" })).toBe("2026-11-03T00:00:00Z");
    expect(lastContactAt({ lastCallAt: null, lastReplyAt: "2026-11-02T00:00:00Z" })).toBe("2026-11-02T00:00:00Z");
    expect(lastContactAt({ lastCallAt: "2026-11-03T00:00:00Z" })).toBe("2026-11-03T00:00:00Z");
    expect(lastContactAt({ lastCallAt: null, lastReplyAt: null })).toBeNull();
  });
  it("the warning says replies count", () => {
    expect(riskWords().gone_quiet).toMatch(/^No call or reply in \d+\+ days$/);
  });
  it("a meeting held on or after the booked date clears 'missed next call' (0440); a reply or an earlier meeting doesn't", () => {
    const booked = { nextCallDate: "2026-11-20", lastCallAt: "2026-11-10T15:00:00Z" };
    expect(dealRisk(p(booked), TODAY).reasons).toContain("missed_next_call");
    expect(dealRisk(p({ ...booked, lastMeetingAt: "2026-11-20T16:00:00Z" }), TODAY).reasons).not.toContain("missed_next_call");
    expect(dealRisk(p({ ...booked, lastMeetingAt: "2026-11-19T16:00:00Z" }), TODAY).reasons).toContain("missed_next_call");
    expect(dealRisk(p({ ...booked, lastReplyAt: "2026-11-21T16:00:00Z" }), TODAY).reasons).toContain("missed_next_call");
  });
});
