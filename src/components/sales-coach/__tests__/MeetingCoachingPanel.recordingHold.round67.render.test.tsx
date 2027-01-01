// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { recordingHolds, RECORDING_QUIET_END } from "@/lib/recordingHold";

/**
 * Supervisor round 67, IMPROVE 1: the meeting panel held the automatic update for every status but idle, so a start that
 * failed ("error") and had already torn the recorder down kept the tab from ever updating by itself. The hold now
 * follows the recorder: connecting, live, or an error while the recorder still runs (a dropped transcription that
 * says "Tap Stop").
 */
const coach = vi.hoisted(() => ({ status: "error" as string, recorderRunning: false }));
vi.mock("@/lib/coach/v5/useMeetingCoaching", () => ({
  useMeetingCoaching: () => ({
    status: coach.status, recorderRunning: coach.recorderRunning, recordingSaved: null, error: "Couldn't start meeting coaching. Try again.",
    micLevel: 0, partial: "", turns: [], currentCue: null, cueStatus: "idle", autoCoach: false, setAutoCoach: () => {},
    requestCue: () => {}, markNearingEnd: () => {}, start: async () => {}, stop: () => {},
  }),
}));
vi.mock("@/components/sales-coach/MeetingTrendTile", () => ({ MeetingTrendTile: () => null }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { MeetingCoachingPanel } from "../MeetingCoachingPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete document.body.dataset.recording; });
const show = () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ meetings: [] }))));
  render(<MeetingCoachingPanel />);
};

describe("supervisor round 67: the meeting's update hold follows its recorder", () => {
  it("a failed start whose recorder was torn down holds nothing", () => {
    coach.status = "error";
    coach.recorderRunning = false;
    show();
    expect(recordingHolds()).toBe(0);
    expect(document.body.dataset.recording).toBeUndefined();
  });
  it("an error while the recorder still runs keeps the hold", () => {
    coach.status = "error";
    coach.recorderRunning = true;
    show();
    expect(recordingHolds()).toBe(1);
  });
  it("a meeting that ends gives the hold back quietly: no reload now (its save follows), the idle countdown restarts", () => {
    coach.status = "live";
    coach.recorderRunning = true;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ meetings: [] }))));
    const { rerender } = render(<MeetingCoachingPanel />);
    expect(recordingHolds()).toBe(1);
    const heard: string[] = [];
    const onEnd = () => heard.push("ended");
    const onQuiet = () => heard.push("quiet");
    window.addEventListener("elostate:recording-ended", onEnd);
    window.addEventListener(RECORDING_QUIET_END, onQuiet);
    coach.status = "idle";
    coach.recorderRunning = false;
    act(() => { rerender(<MeetingCoachingPanel />); });
    window.removeEventListener("elostate:recording-ended", onEnd);
    window.removeEventListener(RECORDING_QUIET_END, onQuiet);
    expect(recordingHolds()).toBe(0);
    expect(heard).toEqual(["quiet"]);
  });
  it("connecting holds, before the recorder has started", () => {
    coach.status = "connecting";
    coach.recorderRunning = false;
    show();
    expect(recordingHolds()).toBe(1);
  });
});
