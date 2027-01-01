// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Cross-exam round 66, F5: LiveCoachingPanel takes the page's recording hold only while status === "live". When the
 * transcription socket drops mid-call, useLiveCoaching goes to "connecting" (auto-reconnect) with the MediaRecorder
 * still running, and to "error" after exhausted reconnects while it says "Your audio is still recording — tap Stop".
 * Both release the hold AND dispatch "elostate:recording-ended", so VersionWatcher.scheduleReload reloads a stale
 * client 1.5 s later, in the middle of the call it exists to protect. (The effect predates round 65's rewrite, which
 * kept its `live` key.)
 */
const hook = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/lib/coach/v5/useLiveCoaching", () => ({ useLiveCoaching: () => hook.state }));
vi.mock("@/lib/coach/v5/persistRecording", () => ({ persistRecording: vi.fn(async () => ({ ok: true })) }));
vi.mock("../SessionRecordingUpload", () => ({ SessionRecordingUpload: () => null }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ mode: "standard" }) }));
import { LiveCoachingPanel } from "../LiveCoachingPanel";

const base = {
  recordingBlob: null, clearRecording: vi.fn(), transcriptSaved: false, finalizing: false, micLevel: 0, status: "live",
  audioCapturing: true, callAudio: "off", prospectPartial: "", turns: [], partial: "", currentCue: null, cueMarked: false,
  markCueUsed: vi.fn(), cueStatus: "idle", cueSummary: null, phase: null, confidence: null, observing: false,
  observeUntil: null, autoCoach: false, setAutoCoach: vi.fn(), agentSpeaking: false, toggleAgentSpeaking: vi.fn(),
  lockHeldWarning: false, anchorHint: null, mode: "auto", setMode: vi.fn(), error: null, start: vi.fn(), stop: vi.fn(),
  requestCue: vi.fn(),
};
afterEach(() => { cleanup(); delete document.body.dataset.recording; });

describe("cross-exam round 66 F5: a reconnect mid-call keeps the update held", () => {
  it.each(["connecting", "error"])("status live → %s with the recorder still capturing: the hold stays, nothing says the recording ended", async (next) => {
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    hook.state = { ...base };
    const { rerender } = render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    expect(recordingHolds()).toBe(1);
    hook.state = { ...base, status: next, audioCapturing: true };
    await act(async () => { rerender(<LiveCoachingPanel sessionId="s1" context="video" active />); });
    window.removeEventListener("elostate:recording-ended", freed);
    expect(freed).not.toHaveBeenCalled();
    expect(recordingHolds()).toBe(1);
  });
  it("Stop gives the hold back quietly, so an update waiting for it doesn't reload during the recording's save", async () => {
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    hook.state = { ...base };
    const { rerender } = render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    expect(recordingHolds()).toBe(1);
    hook.state = { ...base, status: "idle", audioCapturing: false };
    await act(async () => { rerender(<LiveCoachingPanel sessionId="s1" context="video" active />); });
    window.removeEventListener("elostate:recording-ended", freed);
    expect(recordingHolds()).toBe(0);
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).not.toHaveBeenCalled();
  });
});
