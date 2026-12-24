// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { useState } from "react";
import { BrowserOwner, checkBrowserOwner, ownerTag } from "../BrowserOwner";

/** Review 2026-12-15: a different person signing in on this browser never sees the previous person's drafts. */
const DRAFT = "execos.dialogue.v1.decision";
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("BrowserOwner", () => {
  it("the first person on a browser keeps their draft", () => {
    localStorage.setItem(DRAFT, "mine");
    checkBrowserOwner("user-a");
    expect(localStorage.getItem(DRAFT)).toBe("mine");
  });
  it("the same person again keeps their draft", () => {
    checkBrowserOwner("user-a");
    localStorage.setItem(DRAFT, "mine");
    checkBrowserOwner("user-a");
    expect(localStorage.getItem(DRAFT)).toBe("mine");
  });
  it("a different person clears the previous person's draft, keeps display preferences", () => {
    checkBrowserOwner("user-a");
    localStorage.setItem(DRAFT, "a's thinking");
    localStorage.setItem("execos.theme.v1", "dark");
    checkBrowserOwner("user-b");
    expect(localStorage.getItem(DRAFT)).toBeNull();
    expect(localStorage.getItem("execos.theme.v1")).toBe("dark");
  });
  it("stores a tag, never the account id", () => {
    checkBrowserOwner("6f1c2e9a-1111-2222-3333-444455556666");
    expect(Object.values({ ...localStorage }).join("")).not.toContain("6f1c2e9a");
    expect(ownerTag("a")).not.toBe(ownerTag("b"));
  });
  // Cross-exam round 10: B signs in in one tab (the browser tag becomes B's), then opens a tab A left open. That tab's
  // own kept drafts are A's, and the browser tag no longer says so.
  it("a tab last used by someone else forgets what it kept, even when the browser already names the new person", () => {
    checkBrowserOwner("user-a"); // A's tab
    sessionStorage.setItem("care:reply-draft.v1", JSON.stringify({ conversationId: "x", text: "A's reply", note: false }));
    localStorage.setItem("elostate.browserOwner.v1", ownerTag("user-b")); // B signed in in another tab
    checkBrowserOwner("user-b"); // B now uses A's old tab
    expect(sessionStorage.getItem("care:reply-draft.v1")).toBeNull();
  });
  it("the same person in the same tab keeps what the tab kept, and a fresh tab keeps nothing to clear", () => {
    sessionStorage.setItem("care:reply-draft.v1", "kept before any tag");
    checkBrowserOwner("user-a");
    expect(sessionStorage.getItem("care:reply-draft.v1")).toBe("kept before any tag");
    checkBrowserOwner("user-a");
    expect(sessionStorage.getItem("care:reply-draft.v1")).toBe("kept before any tag");
  });
  it("clears before the page below it reads its draft", () => {
    checkBrowserOwner("user-a");
    localStorage.setItem(DRAFT, "a's thinking");
    let seen: string | null = "unset";
    function Page() {
      useState(() => { seen = localStorage.getItem(DRAFT); return null; });
      return null;
    }
    render(<><BrowserOwner userId="user-b" /><Page /></>);
    expect(seen).toBeNull();
  });
});
