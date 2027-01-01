// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Supervisor round 68: "this call's recording was deleted" is shown from its own state, so a later error sits beside it
 * instead of replacing it (it used to go through the one error line and was never said again).
 */
const hook = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/lib/coach/v5/useLiveCoaching", async (orig) => ({ ...((await orig()) as object), useLiveCoaching: () => hook.state }));
vi.mock("@/lib/coach/v5/persistRecording", () => ({ persistRecording: vi.fn(async () => ({ ok: true })) }));
vi.mock("../SessionRecordingUpload", () => ({ SessionRecordingUpload: () => <div>RECOVER-BOX</div> }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ mode: "standard" }) }));

import { LiveCoachingPanel } from "../LiveCoachingPanel";
import { RECORDING_DELETED_LINE } from "@/lib/coach/v5/useLiveCoaching";

const base = {
  recordingBlob: null,
  clearRecording: vi.fn(),
  transcriptSaved: false,
  finalizing: false,
  micLevel: 0,
  status: "idle",
  audioCapturing: false,
  callAudio: "off",
  prospectPartial: "",
  turns: [],
  partial: "",
  currentCue: null,
  cueMarked: false,
  markCueUsed: vi.fn(),
  cueStatus: "idle",
  cueSummary: null,
  phase: null,
  confidence: null,
  observing: false,
  observeUntil: null,
  autoCoach: false,
  setAutoCoach: vi.fn(),
  agentSpeaking: false,
  toggleAgentSpeaking: vi.fn(),
  lockHeldWarning: false,
  anchorHint: null,
  mode: "auto",
  setMode: vi.fn(),
  error: null,
  start: vi.fn(),
  stop: vi.fn(),
  requestCue: vi.fn(),
};

describe("LiveCoachingPanel: a deleted recording stays said", () => {
  afterEach(cleanup);
  it("the deleted line and a later error are both on screen", () => {
    hook.state = { ...base, status: "live", audioCapturing: true, recordingDeleted: true, error: "The coach lost its connection." };
    render(<LiveCoachingPanel sessionId="s1" context="phone" />);
    expect(screen.getByText(RECORDING_DELETED_LINE).getAttribute("role")).toBe("status");
    expect(screen.getByText("The coach lost its connection.")).toBeTruthy();
  });
  it("not shown while the recording is kept", () => {
    hook.state = { ...base, status: "live", audioCapturing: true, recordingDeleted: false };
    render(<LiveCoachingPanel sessionId="s1" context="phone" />);
    expect(screen.queryByText(RECORDING_DELETED_LINE)).toBeNull();
  });
});
