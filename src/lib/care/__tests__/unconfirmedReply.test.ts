// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { readUnconfirmedReply, markUnconfirmedReply, clearUnconfirmedReply, forgetUnconfirmedReplies } from "../unconfirmedReply";

/** Replies that may have reached the customer, kept per conversation and per set of words (cross-exam round 19). */
afterEach(() => {
  vi.restoreAllMocks();
  forgetUnconfirmedReplies();
  window.sessionStorage.clear();
});

describe("unconfirmedReply", () => {
  it("is kept for its own conversation and words only", () => {
    markUnconfirmedReply("a", "  Refund sent ", false);
    expect(readUnconfirmedReply("a", "Refund sent")).toEqual({ text: "Refund sent", checked: false, note: false });
    expect(readUnconfirmedReply("b", "Refund sent")).toBeNull();
    expect(readUnconfirmedReply("a", "Other words")).toBeNull();
  });

  it("clearing one conversation or one set of words leaves the rest", () => {
    markUnconfirmedReply("a", "One", false);
    markUnconfirmedReply("a", "Two", false);
    markUnconfirmedReply("b", "One", false);
    clearUnconfirmedReply("a", "One");
    expect(readUnconfirmedReply("a", "One")).toBeNull();
    expect(readUnconfirmedReply("a", "Two")).not.toBeNull();
    expect(readUnconfirmedReply("b", "One")).not.toBeNull();
  });

  it("marking again updates whether the thread was checked", () => {
    markUnconfirmedReply("a", "One", false);
    markUnconfirmedReply("a", "One", true);
    expect(readUnconfirmedReply("a", "One")).toEqual({ text: "One", checked: true, note: false });
  });

  it("damaged storage reads as nothing, and blank words are never kept", () => {
    window.sessionStorage.setItem("care:unconfirmed-replies.v2", "{not json");
    expect(readUnconfirmedReply("a", "One")).toBeNull();
    window.sessionStorage.setItem("care:unconfirmed-replies.v2", JSON.stringify({ a: [{ text: 5 }, { text: "One", checked: "yes" }] }));
    expect(readUnconfirmedReply("a", "One")).toEqual({ text: "One", checked: false, note: false });
    markUnconfirmedReply("c", "   ", false);
    expect(readUnconfirmedReply("c", "")).toBeNull();
  });

  it("keeps the most recent conversations only", () => {
    for (let i = 0; i < 25; i++) markUnconfirmedReply(`c${i}`, "Hi", false);
    expect(readUnconfirmedReply("c0", "Hi")).toBeNull();
    expect(readUnconfirmedReply("c24", "Hi")).not.toBeNull();
  });

  // Cross-exam round 20.
  it("a note and a reply with the same words are kept apart", () => {
    markUnconfirmedReply("a", "Waiting on refunds", false, true);
    expect(readUnconfirmedReply("a", "Waiting on refunds")).toBeNull();
    expect(readUnconfirmedReply("a", "Waiting on refunds", true)).toEqual({ text: "Waiting on refunds", checked: false, note: true });
    markUnconfirmedReply("a", "Waiting on refunds", false);
    clearUnconfirmedReply("a", "Waiting on refunds", true);
    expect(readUnconfirmedReply("a", "Waiting on refunds", true)).toBeNull();
    expect(readUnconfirmedReply("a", "Waiting on refunds")).not.toBeNull();
  });

  it("storage that refuses writes keeps the record in memory until sign-out", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    markUnconfirmedReply("a", "Refund sent", false);
    expect(readUnconfirmedReply("a", "Refund sent")).not.toBeNull();
    markUnconfirmedReply("a", "Refund sent", true);
    expect(readUnconfirmedReply("a", "Refund sent")?.checked).toBe(true);
    clearUnconfirmedReply("a", "Refund sent");
    expect(readUnconfirmedReply("a", "Refund sent")).toBeNull();
    markUnconfirmedReply("a", "Again", false);
    forgetUnconfirmedReplies();
    expect(readUnconfirmedReply("a", "Again")).toBeNull();
  });
});
