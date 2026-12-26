// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 51 proof tests (C-COM-14 notifications). Kill three mutations that survive the shipped suite:
 *  A14 — My feedback marks the FIRST support answer seen instead of the latest (a thread with several answers then keeps
 *        the "My feedback" count up forever);
 *  A13 — the answers badge stops listening to `storage` (a thread opened in another tab never drops this tab's count);
 *  A5  — marking the same answer seen again re-announces it (every re-render of an open thread fires the event).
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => ({ enabled: false }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/observe", () => ({ observePatterns: vi.fn() }));
vi.mock("../FeedbackScreenshotEditor", () => ({ FeedbackScreenshotEditor: () => null }));
import MyFeedbackPage from "@/app/dashboard/feedback/page";
import { SupportAnswersBadge } from "@/components/layout/SupportBadges";
import { markAnswerSeen, SUPPORT_SEEN_EVENT } from "@/lib/support/supportWaiting";

const FID = "bd19836d-db62-411c-85ab-251ccaca5645";
const KEY = "elostate.supportSeen.v1";
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("cx51: seen-marking", () => {
  it("A14: a thread with several support answers marks the LATEST one seen", async () => {
    const events = [
      { status: "need_more_info", note: "Which browser?", bySupport: true, at: "2026-12-26T03:00:00Z" },
      { status: null, note: "Safari", bySupport: false, at: "2026-12-26T04:00:00Z" },
      { status: null, note: "Which version?", bySupport: true, at: "2026-12-26T05:00:00Z" },
    ];
    const row = { id: FID, kind: "bug", title: "Export is blank", body: "", page_path: "/x", payload: {}, status: "open", triaged_at: null, resolved_at: null, resolution_note: null, duplicate_of: null, created_at: "2026-12-26T01:00:00Z", support: { requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: "need_more_info", events } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row] }))));
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual({ [FID]: "2026-12-26T05:00:00Z" });
  });

  it("A13: a thread opened in another tab (storage event) drops this tab's count", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answers: [{ feedbackId: "f1", at: "2026-12-26T03:00:00Z" }] }))));
    render(<SupportAnswersBadge refreshKey="/a" />);
    await screen.findByText("1");
    // The other tab wrote localStorage; this tab hears only `storage`, never SUPPORT_SEEN_EVENT.
    window.localStorage.setItem(KEY, JSON.stringify({ f1: "2026-12-26T03:00:00Z" }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    });
    await waitFor(() => expect(screen.queryByText("1")).toBeNull());
  });

  it("A5: marking the same answer seen again is silent", () => {
    const heard = vi.fn();
    window.addEventListener(SUPPORT_SEEN_EVENT, heard);
    markAnswerSeen("f9", "2026-12-26T04:00:00Z");
    markAnswerSeen("f9", "2026-12-26T04:00:00Z");
    window.removeEventListener(SUPPORT_SEEN_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
