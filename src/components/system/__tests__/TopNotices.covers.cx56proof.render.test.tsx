// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TopNotices, SAMPLE_DATA_LINE } from "../TopNotices";

/**
 * cx56 proof (finding F1): TopNotices moved the sample-data and outage lines out of the page flow into a fixed bar
 * (inset-x-0 top-0 z-90) and reserves no room for it. On every ordinary dashboard page (not a module shell) the bar now
 * lies over the sticky TopBar (top-0 z-30, 44px on a phone, whose left button is "Open menu") and the top of the sidebar
 * (z-40, its Collapse button), where before the line pushed them down. A sample company sees it on every new tab until
 * Hide is pressed; everyone sees it during an outage. jsdom has no layout, so this pins the missing piece structurally: when
 * a line shows, something in the page flow must take its height (or the page must be offset by it). FAILS today.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("cx56: the fixed notices keep the page's own top controls clear", () => {
  it("a shown line leaves an in-flow placeholder (or offset) so the TopBar isn't covered", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { container } = render(<TopNotices sandbox />);
    expect(screen.getByText(SAMPLE_DATA_LINE)).toBeTruthy();
    const inFlow = [...container.children].filter((el) => !(el as HTMLElement).className.includes("fixed"));
    const offset = document.documentElement.style.getPropertyValue("--top-notices-h");
    expect(inFlow.length > 0 || offset !== "").toBe(true);
  });
});
