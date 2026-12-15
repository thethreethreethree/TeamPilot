import { describe, it, expect } from "vitest";
import { suggestTodos, BOOK_WINDOW_DAYS, FOLLOW_UP_WINDOW_DAYS } from "../suggestedTodos";

/** C-ENG-09: rule-based suggestions, tied to the call that raised them, that expire; each rule's off-switch pinned. */
const deal = (o: Partial<Parameters<typeof suggestTodos>[0][number]> = {}) => ({ id: "p1", name: "Acme", status: "open", lastCallAt: "2026-12-10T15:00:00Z", nextCallDate: null, lastReplyAt: null, openTodos: 0, ...o });
const kinds = (d = deal(), today = "2026-12-12") => suggestTodos([d], today).map((s) => s.kind);

describe("suggestTodos", () => {
  it("a recent call with nothing booked, no to-do and no reply: book and follow up, keyed to the call's day", () => {
    const s = suggestTodos([deal()], "2026-12-12");
    expect(s.map((x) => [x.kind, x.key, x.expires])).toEqual([
      ["follow_up", "follow_up:p1:2026-12-10", "2026-12-13"],
      ["book_meeting", "book_meeting:p1:2026-12-10", "2026-12-17"],
    ]);
    expect(s[1]!.title).toBe("Book the next meeting with Acme");
    expect(s[0]!.why).toMatch(/no reply/);
  });
  it("the call's day is the rep's own: a 07:30 Manila call is keyed and timed from that day", () => {
    const early = deal({ lastCallAt: "2026-12-10T23:30:00Z" }); // 07:30 on 11 Dec in Manila (offset -480)
    expect(suggestTodos([early], "2026-12-12", -480).map((x) => x.key)).toEqual(["follow_up:p1:2026-12-11", "book_meeting:p1:2026-12-11"]);
    expect(suggestTodos([early], "2026-12-14", -480).map((x) => x.kind)).toEqual(["follow_up", "book_meeting"]);
    expect(suggestTodos([early], "2026-12-14").map((x) => x.kind)).toEqual(["book_meeting"]); // the UTC day it replaces
  });
  it("each expires after its window, counted from the call's day", () => {
    expect(kinds(deal(), "2026-12-13")).toEqual(["follow_up", "book_meeting"]);
    expect(kinds(deal(), "2026-12-14")).toEqual(["book_meeting"]);
    expect(kinds(deal(), "2026-12-17")).toEqual(["book_meeting"]);
    expect(kinds(deal(), "2026-12-18")).toEqual([]);
    expect(BOOK_WINDOW_DAYS).toBeGreaterThan(FOLLOW_UP_WINDOW_DAYS);
  });
  it("a booked call ends book; a past booked call doesn't", () => {
    expect(kinds(deal({ nextCallDate: "2026-12-15" }))).toEqual(["follow_up"]);
    expect(kinds(deal({ nextCallDate: "2026-12-12" }))).toEqual(["follow_up"]);
    expect(kinds(deal({ nextCallDate: "2026-12-11" }))).toEqual(["follow_up", "book_meeting"]);
  });
  it("an open to-do or a reply since the call ends follow up; a reply before the call doesn't", () => {
    expect(kinds(deal({ openTodos: 1 }))).toEqual(["book_meeting"]);
    expect(kinds(deal({ lastReplyAt: "2026-12-11T09:00:00Z" }))).toEqual(["book_meeting"]);
    expect(kinds(deal({ lastReplyAt: "2026-12-09T09:00:00Z" }))).toEqual(["follow_up", "book_meeting"]);
  });
  it("won, lost, never called and future-dated calls raise nothing", () => {
    expect(kinds(deal({ status: "won" }))).toEqual([]);
    expect(kinds(deal({ status: "lost" }))).toEqual([]);
    expect(kinds(deal({ lastCallAt: null }))).toEqual([]);
    expect(kinds(deal({ lastCallAt: "2026-12-13T01:00:00Z" }))).toEqual([]);
  });
});
