// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Cross-exam round 66, F4 (adjacent, predates these commits): recordingHold.ts lists the recorders that hold the page's
 * automatic update, and the meeting coach's recorder (useMeetingCoaching: a MediaRecorder uploading 15-second chunks
 * to the same audio-chunk route) is not one of them. While a coached meeting records, VersionWatcher may reload the
 * page and end the recording, which the hold exists to prevent.
 */
vi.mock("@/lib/coach/v5/useMeetingCoaching", () => ({
  useMeetingCoaching: () => ({
    status: "live", recordingSaved: null, error: null, micLevel: 0, partial: "", turns: [], currentCue: null,
    cueStatus: "idle", autoCoach: false, setAutoCoach: () => {}, requestCue: () => {}, markNearingEnd: () => {},
    start: async () => {}, stop: () => {},
  }),
}));
vi.mock("@/components/sales-coach/MeetingTrendTile", () => ({ MeetingTrendTile: () => null }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { MeetingCoachingPanel } from "../MeetingCoachingPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete document.body.dataset.recording; });

describe("cross-exam round 66 F4: a recording meeting holds the automatic update", () => {
  it("while the meeting coach is live, the page's recording hold is taken", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ meetings: [] }))));
    render(<MeetingCoachingPanel />);
    expect(recordingHolds()).toBe(1);
    expect(document.body.dataset.recording).toBe("1");
  });
});
