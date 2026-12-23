// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { useHubFrameInert } from "../useHubFrameInert";

// The hub sidebar behind a full-screen module shell is out of sight, so it must be out of the tab order too (S2,
// 2026-12-24): inert while the shell is mounted, back after, and an element already inert is left as it was.
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("useHubFrameInert", () => {
  it("makes the hub frame inert while active and restores it after", () => {
    document.body.innerHTML = '<aside data-hub-frame></aside><button data-hub-frame inert></button><nav></nav>';
    const [aside, button] = Array.from(document.querySelectorAll("[data-hub-frame]"));
    const h = renderHook(() => useHubFrameInert(true));
    expect(aside!.hasAttribute("inert")).toBe(true);
    expect(document.querySelector("nav")!.hasAttribute("inert")).toBe(false);
    h.unmount();
    expect(aside!.hasAttribute("inert")).toBe(false);
    expect(button!.hasAttribute("inert")).toBe(true);
  });
  it("a tagged element that mounts after the shell is made inert too, and restored after (round 2)", async () => {
    document.body.innerHTML = "<aside data-hub-frame></aside>";
    const h = renderHook(() => useHubFrameInert(true));
    const late = document.createElement("button");
    late.setAttribute("data-hub-frame", "");
    document.body.appendChild(late);
    await new Promise((r) => setTimeout(r, 0));
    expect(late.hasAttribute("inert")).toBe(true);
    h.unmount();
    expect(late.hasAttribute("inert")).toBe(false);
    // After unmount, nothing is watching: a newly mounted element stays usable.
    const after = document.createElement("button");
    after.setAttribute("data-hub-frame", "");
    document.body.appendChild(after);
    await new Promise((r) => setTimeout(r, 0));
    expect(after.hasAttribute("inert")).toBe(false);
  });
  it("does nothing when not active (an unlocked Remote Sales keeps the sidebar usable)", () => {
    document.body.innerHTML = "<aside data-hub-frame></aside>";
    renderHook(() => useHubFrameInert(false));
    expect(document.querySelector("aside")!.hasAttribute("inert")).toBe(false);
  });
});
