// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Supervisor round 59: the update banner can stay up a long time while an unsaved answer holds it, so its height is
 * kept in --update-banner-h, and the page's end, the sidebar and the floating chat and feedback buttons make room for it.
 */
let VersionWatcher: typeof import("../VersionWatcher").VersionWatcher;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
  ({ VersionWatcher } = await import("../VersionWatcher"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ build: { commit: "new" } }), { status: 200 })));
  window.sessionStorage.clear();
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--update-banner-h");
});
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe("room for the update banner (round 59)", () => {
  it("is set to the banner's height while it shows and taken away with it", async () => {
    expect(document.documentElement.style.getPropertyValue("--update-banner-h")).toBe("");
    const r = render(<VersionWatcher />);
    await settle();
    await screen.findByText("A new version of the app is available.");
    expect(document.documentElement.style.getPropertyValue("--update-banner-h")).toBe("60px");
    r.unmount();
    expect(document.documentElement.style.getPropertyValue("--update-banner-h")).toBe("");
  });
  it("no banner, no room", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ build: { commit: "old" } }), { status: 200 })));
    render(<VersionWatcher />);
    await settle();
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--update-banner-h")).toBe("");
  });
  it("the page's end, the sidebar and the floating buttons use it", () => {
    const uses: Array<[string, string, number]> = [
      ["src/app/dashboard/layout.tsx", "pb-[var(--update-banner-h,0px)]", 1],
      ["src/components/layout/Sidebar.tsx", "h-[calc(100dvh-var(--top-notices-h,0px)-var(--update-banner-h,0px))]", 1],
      ["src/components/care/CareChatWidget.tsx", "bottom-[calc(1rem+var(--update-banner-h,0px))]", 2],
      ["src/components/care/CareChatWidget.tsx", "calc(100dvh-2rem-var(--update-banner-h,0px))", 1],
      ["src/components/feedback/FeedbackButton.tsx", "bottom-[calc(1rem+var(--update-banner-h,0px))]", 1],
    ];
    for (const [f, cls, n] of uses) expect(readFileSync(f, "utf8").split(cls).length - 1, `${f} ${cls}`).toBe(n);
  });
});
