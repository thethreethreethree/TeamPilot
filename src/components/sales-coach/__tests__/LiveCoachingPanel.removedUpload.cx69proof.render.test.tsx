// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 69 (commit 280824c65): "A call whose recording was deleted says it can't take another instead of
 * offering an upload" was wired into SessionDetailView and the after-pitch page only (recordingRemoved). The live panel
 * itself knows (useLiveCoaching's recordingDeleted), yet after Stop its persist is refused (410, the server deletes the
 * bytes) and the panel then offers the rep "Live transcript didn't save — recover it from the recording" with the
 * in-memory blob, which SessionRecordingUpload uploads into another 410. The sibling surface was not given the flag.
 */
const hook = vi.hoisted(() => ({ state: {} as Record<string, unknown>, uploadProps: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/coach/v5/useLiveCoaching", async (orig) => ({ ...((await orig()) as object), useLiveCoaching: () => hook.state }));
vi.mock("@/lib/coach/v5/persistRecording", () => ({
  persistRecording: vi.fn(async () => {
    throw new Error("This call's recording was deleted, so its audio isn't stored again.");
  }),
}));
vi.mock("../SessionRecordingUpload", () => ({
  SessionRecordingUpload: (p: Record<string, unknown>) => {
    hook.uploadProps.push(p);
    return p.recordingRemoved ? <div>REMOVED-NOTE</div> : <div>RECOVER-BOX</div>;
  },
}));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ mode: "standard" }) }));

import { LiveCoachingPanel } from "../LiveCoachingPanel";

const base = {
  recordingBlob: null, clearRecording: vi.fn(), transcriptSaved: false, finalizing: false, micLevel: 0, status: "idle",
  audioCapturing: false, callAudio: "off", prospectPartial: "", turns: [], partial: "", currentCue: null, cueMarked: false,
  markCueUsed: vi.fn(), cueStatus: "idle", cueSummary: null, phase: null, confidence: null, observing: false, observeUntil: null,
  autoCoach: false, setAutoCoach: vi.fn(), agentSpeaking: false, toggleAgentSpeaking: vi.fn(), lockHeldWarning: false,
  anchorHint: null, mode: "auto", setMode: vi.fn(), error: null, start: vi.fn(), stop: vi.fn(), requestCue: vi.fn(),
};

describe("cross-exam round 69: the live panel after a deleted recording", () => {
  afterEach(cleanup);
  it("does not offer an upload of the in-memory recording for a call whose recording was deleted", async () => {
    hook.uploadProps = [];
    hook.state = { ...base, status: "ended", recordingDeleted: true, recordingBlob: new Blob([new Uint8Array(64)], { type: "audio/webm" }) };
    render(<LiveCoachingPanel sessionId="s1" context="phone" />);
    // Wait for the refused persist to settle (savingState "failed"), which is when the recovery box shows.
    await waitFor(() => expect(screen.queryByText(/Saving your recording/)).toBeNull());
    expect(screen.queryByText("RECOVER-BOX")).toBeNull();
  });
});
