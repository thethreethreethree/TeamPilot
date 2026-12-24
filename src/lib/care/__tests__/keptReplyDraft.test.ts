// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { readKeptReplyDraft, keepReplyDraft } from "../keptReplyDraft";

beforeEach(() => window.sessionStorage.clear());
const KEY = "care:reply-drafts.v2";
const LEGACY = "care:reply-draft.v1";
const put = (v: unknown) => window.sessionStorage.setItem(KEY, typeof v === "string" ? v : JSON.stringify(v));

describe("keptReplyDraft — one unsent reply per conversation", () => {
  it("keeps each conversation's reply with its note mode, and never returns another conversation's", () => {
    keepReplyDraft("a", "Hello", true);
    keepReplyDraft("b", "Other", false);
    expect(readKeptReplyDraft("a")).toEqual({ conversationId: "a", text: "Hello", note: true, ai: null });
    expect(readKeptReplyDraft("b")).toEqual({ conversationId: "b", text: "Other", note: false, ai: null });
    expect(readKeptReplyDraft("c")).toBeNull();
  });
  it("typing in one conversation never replaces another's kept reply (cross-exam round 17)", () => {
    keepReplyDraft("a", "Refused reply, promised as kept", false);
    keepReplyDraft("b", "x", false);
    keepReplyDraft("b", "xy", false);
    expect(readKeptReplyDraft("a")?.text).toBe("Refused reply, promised as kept");
  });
  it("an emptied reply forgets only its own conversation's", () => {
    keepReplyDraft("a", "Hello", false);
    keepReplyDraft("b", "Bye", false);
    keepReplyDraft("b", "", false);
    expect(readKeptReplyDraft("a")?.text).toBe("Hello");
    expect(readKeptReplyDraft("b")).toBeNull();
    keepReplyDraft("a", "   ", false);
    expect(readKeptReplyDraft("a")).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });
  it("keeps the twenty most recent conversations", () => {
    for (let i = 0; i < 22; i++) keepReplyDraft(`c${i}`, `reply ${i}`, false);
    expect(readKeptReplyDraft("c0")).toBeNull();
    expect(readKeptReplyDraft("c1")).toBeNull();
    expect(readKeptReplyDraft("c2")?.text).toBe("reply 2");
    keepReplyDraft("c2", "reply 2, edited", false); // written again: now the most recent
    keepReplyDraft("c22", "reply 22", false);
    expect(readKeptReplyDraft("c2")?.text).toBe("reply 2, edited");
    expect(readKeptReplyDraft("c3")).toBeNull();
  });
  it("reads nothing from a missing, broken or blank entry", () => {
    expect(readKeptReplyDraft("a")).toBeNull();
    put("{not json");
    expect(readKeptReplyDraft("a")).toBeNull();
    put({ a: { text: "  " } });
    expect(readKeptReplyDraft("a")).toBeNull();
    put({ a: { text: 7 } });
    expect(readKeptReplyDraft("a")).toBeNull();
    put(["a"]);
    expect(readKeptReplyDraft("a")).toBeNull();
  });
  it("a note flag that is not exactly false reads as a note, so a damaged entry never goes to the customer", () => {
    put({ a: { text: "x", note: "yes" } });
    expect(readKeptReplyDraft("a")?.note).toBe(true);
    put({ a: { text: "x" } });
    expect(readKeptReplyDraft("a")?.note).toBe(true);
    put({ a: { text: "x", note: false } });
    expect(readKeptReplyDraft("a")?.note).toBe(false);
  });
  it("keeps a Co-Pilot draft's original and reasoning; a damaged Co-Pilot part reads as none", () => {
    keepReplyDraft("a", "Edited", false, { original: "Drafted", reasoning: "why" });
    expect(readKeptReplyDraft("a")?.ai).toEqual({ original: "Drafted", reasoning: "why" });
    keepReplyDraft("a", "Edited", false, { original: "Drafted", reasoning: null });
    expect(readKeptReplyDraft("a")?.ai).toEqual({ original: "Drafted", reasoning: null });
    put({ a: { text: "x", note: false, ai: { original: 5 } } });
    expect(readKeptReplyDraft("a")?.ai).toBeNull();
    put({ a: { text: "x", note: false, ai: { original: "" } } });
    expect(readKeptReplyDraft("a")?.ai).toBeNull();
    put({ a: { text: "x", note: false, ai: { original: "d", reasoning: 3 } } });
    expect(readKeptReplyDraft("a")?.ai).toEqual({ original: "d", reasoning: null });
  });
  it("a reply kept before this change (the old single slot) still comes back for its own conversation, then moves over", () => {
    window.sessionStorage.setItem(LEGACY, JSON.stringify({ conversationId: "a", text: "Kept before the deploy", note: false }));
    expect(readKeptReplyDraft("a")).toEqual({ conversationId: "a", text: "Kept before the deploy", note: false, ai: null });
    expect(readKeptReplyDraft("b")).toBeNull();
    keepReplyDraft("b", "New", false);
    expect(window.sessionStorage.getItem(LEGACY)).not.toBeNull(); // another conversation leaves it alone
    keepReplyDraft("a", "Kept before the deploy, edited", false);
    expect(window.sessionStorage.getItem(LEGACY)).toBeNull();
    expect(readKeptReplyDraft("a")?.text).toBe("Kept before the deploy, edited");
  });
});
