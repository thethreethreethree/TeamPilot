// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  it("counts the banner's bottom margin (the phone's safe area) in the room (cross-exam round 60)", async () => {
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element) => {
      const st = real(el);
      return el.getAttribute("role") === "status" ? ({ ...st, marginBottom: "34px" } as CSSStyleDeclaration) : st;
    });
    render(<VersionWatcher />);
    await settle();
    await screen.findByText("A new version of the app is available.");
    expect(document.documentElement.style.getPropertyValue("--update-banner-h")).toBe("94px");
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
      // Cross-exam round 60: the full-screen shells end above it too.
      ["src/components/care/CareShell.tsx", "bottom-[var(--update-banner-h,0px)]", 2], // the shell and its phone drawer (round 61)
      ["src/components/care/CareShell.tsx", "h-[calc(100dvh-var(--top-notices-h,0px)-var(--update-banner-h,0px))]", 1],
      ["src/components/sales-coach/SalesCoachShell.tsx", "bottom-[var(--update-banner-h,0px)]", 1],
      ["src/components/remote-sales/RemoteSalesShell.tsx", "bottom-[var(--update-banner-h,0px)]", 1],
      ["src/components/care/mobile/CareRadialHome.tsx", "bottom-[var(--update-banner-h,0px)]", 4], // the page and its three bottom sheets (round 61)
      ["src/components/auth/ModuleNoAccess.tsx", "bottom-[var(--update-banner-h,0px)]", 1],
    ];
    for (const [f, cls, n] of uses) expect(readFileSync(f, "utf8").split(cls).length - 1, `${f} ${cls}`).toBe(n);
  });
});

describe("dialogs end above the update notice (supervisor round 60)", () => {
  it("the shared Modal and each custom dialog under z-[85] stop at the notice's top", () => {
    const ABOVE = "fixed inset-x-0 top-0 bottom-[var(--update-banner-h,0px)]";
    const files = [
      "src/components/ui/Modal.tsx",
      "src/components/care/ResolutionCaptureModal.tsx",
      "src/components/team/AddAgentDialog.tsx",
      "src/components/team/TeamPasswordsDialog.tsx",
      "src/components/sales-coach/ScoringRubricSheet.tsx",
      "src/components/care/mobile/RcdMobileSheet.tsx",
      "src/components/feedback/FeedbackPanel.tsx",
      "src/components/learning/AskJeffPanel.tsx",
      "src/app/dashboard/admin/team-check/page.tsx",
      "src/app/dashboard/team/page.tsx",
      "src/components/care/ConversationsApp.tsx",
      "src/components/sales-coach/PitchScorePanel.tsx",
    ];
    const missing = files.filter((f) => !readFileSync(join(process.cwd(), f), "utf8").includes(ABOVE));
    expect(missing).toEqual([]);
    expect(readFileSync(join(process.cwd(), "src/components/ui/Modal.tsx"), "utf8")).toContain("max-h-[calc(90dvh-var(--update-banner-h,0px))]");
  });
});

describe("the chat topic page leaves room for the update notice (supervisor round 60)", () => {
  it("its height takes off both notice lines, so the composer is never under the update notice", () => {
    const code = readFileSync(join(process.cwd(), "src/app/dashboard/chats/[id]/page.tsx"), "utf8");
    expect(code).toContain("h-[calc(100dvh-var(--top-notices-h,0px)-var(--update-banner-h,0px))] w-full bg-base flex flex-col overflow-hidden");
    expect(code).not.toContain('"h-screen w-full bg-base flex flex-col overflow-hidden"');
  });
});
