// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { markAnswerSeen, SUPPORT_SEEN_EVENT, supportWaiting, supportWaitingCount, unseenAnswers } from "../supportWaiting";
import { latestAnswers } from "../supportRequests";

/** What counts as waiting on support, and which answers a sender has not opened (C-COM-14 notifications, 2026-12-26). */
beforeEach(() => window.localStorage.clear());

describe("supportWaiting", () => {
  it("never answered is new; a status always comes with an answer", () => {
    expect(supportWaiting({ status: null })).toBe("new");
    expect(supportWaiting({ status: null, answered_at: null, last_reply_at: "2026-12-26T01:00:00Z" })).toBe("new");
  });
  it("a reply after support's last answer waits again; one before it, or at the same moment, does not", () => {
    expect(supportWaiting({ status: "need_more_info", answered_at: "2026-12-26T03:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" })).toBe("replied");
    expect(supportWaiting({ status: "fixed", answered_at: "2026-12-26T05:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" })).toBeNull();
    expect(supportWaiting({ status: null, answered_at: "2026-12-26T05:00:00Z", last_reply_at: "2026-12-26T05:00:00Z" })).toBeNull();
    expect(supportWaiting({ status: null, answered_at: "2026-12-26T05:00:00Z" })).toBeNull();
  });
  it("counts both kinds", () => {
    expect(supportWaitingCount([{ status: null }, { status: "fixed", answered_at: "a" }, { status: null, answered_at: "2026-12-26T01:00:00Z", last_reply_at: "2026-12-26T02:00:00Z" }])).toBe(2);
  });
});

describe("unseen answers", () => {
  const A = [{ feedbackId: "f1", at: "2026-12-26T03:00:00Z" }, { feedbackId: "f2", at: "2026-12-26T04:00:00Z" }];
  it("an answer never opened, or newer than when it was opened, is unseen", () => {
    expect(unseenAnswers(A)).toBe(2);
    markAnswerSeen("f1", "2026-12-26T03:00:00Z");
    expect(unseenAnswers(A)).toBe(1);
    expect(unseenAnswers([{ feedbackId: "f1", at: "2026-12-26T06:00:00Z" }])).toBe(1);
  });
  it("opening an older answer never moves the seen time back, and only a change announces itself", () => {
    const heard = vi.fn();
    window.addEventListener(SUPPORT_SEEN_EVENT, heard);
    markAnswerSeen("f2", "2026-12-26T04:00:00Z");
    markAnswerSeen("f2", "2026-12-26T02:00:00Z");
    expect(heard).toHaveBeenCalledTimes(1);
    expect(unseenAnswers(A)).toBe(1);
    window.removeEventListener(SUPPORT_SEEN_EVENT, heard);
  });
  it("unreadable storage counts every answer as unseen rather than hiding one", () => {
    window.localStorage.setItem("elostate.supportSeen.v1", "not json");
    expect(unseenAnswers(A)).toBe(2);
    window.localStorage.setItem("elostate.supportSeen.v1", "[1]");
    expect(unseenAnswers(A)).toBe(2);
    // A stored list is replaced by a record, so opening a thread still counts.
    markAnswerSeen("f1", "2026-12-26T03:00:00Z");
    expect(unseenAnswers(A)).toBe(1);
  });
  it("storage that refuses a write keeps the count", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(() => markAnswerSeen("f1", "2026-12-26T03:00:00Z")).not.toThrow();
    spy.mockRestore();
    expect(unseenAnswers(A)).toBe(2);
  });
});

describe("latestAnswers", () => {
  it("the newest support answer per request, whatever order they arrive in; unanswered requests are left out", () => {
    expect(
      latestAnswers(
        [{ id: "q1", feedback_id: "f1" }, { id: "q2", feedback_id: "f2" }, { id: "q3", feedback_id: "f3" }],
        [{ request_id: "q1", at: "2026-12-26T05:00:00Z" }, { request_id: "q1", at: "2026-12-26T03:00:00Z" }, { request_id: "q2", at: "2026-12-26T01:00:00Z" }],
      ),
    ).toEqual([{ feedbackId: "f1", at: "2026-12-26T05:00:00Z" }, { feedbackId: "f2", at: "2026-12-26T01:00:00Z" }]);
  });
});
