// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { useState } from "react";
import { BrowserOwner, checkBrowserOwner, ownerTag } from "../BrowserOwner";

/** Review 2026-12-15: a different person signing in on this browser never sees the previous person's drafts. */
const DRAFT = "execos.dialogue.v1.decision";
beforeEach(() => localStorage.clear());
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
