// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Pre-Zoom audit 2026-12-01: after Stop, /finalize answers only once the coaching engines and the pitch score are
 * done (often a minute). Until then the transcript isn't marked saved, and the panel used to say "Live transcription
 * didn't capture this call" with a Recover button — a paid second transcription that the label step then refuses.
 * While the finalize is in flight it now says the call is being saved instead.
 */
const hook = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/lib/coach/v5/useLiveCoaching", () => ({ useLiveCoaching: () => hook.state }));
vi.mock("@/lib/coach/v5/persistRecording", () => ({ persistRecording: vi.fn(async () => ({ ok: true })) }));
vi.mock("../SessionRecordingUpload", () => ({ SessionRecordingUpload: () => <div>RECOVER-BOX</div> }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ mode: "standard" }) }));

import { LiveCoachingPanel } from "../LiveCoachingPanel";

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

describe("LiveCoachingPanel after Stop", () => {
  afterEach(cleanup);

  it("while the finalize is in flight: 'saving', no 'didn't capture', no recover box", async () => {
    hook.state = { ...base, finalizing: true, recordingBlob: new Blob(["a"]) };
    const { container } = render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    expect(screen.getByText(/Saving your call and writing its review/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/didn.t (capture|save)/);
    expect(container.textContent).not.toContain("RECOVER-BOX");
    await new Promise((r) => setTimeout(r, 0)); // let the recording's save settle: still no false alarm
    expect(container.textContent).not.toMatch(/didn.t (capture|save)/);
  });

  it("when the finalize ended without saving: the recover path is offered", async () => {
    hook.state = { ...base, finalizing: false, recordingBlob: new Blob(["a"]) };
    const { container } = render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    await screen.findByText(/didn.t (capture|save)/); // after the recording's own save settles
    expect(container.textContent).toContain("RECOVER-BOX");
  });

  it("phone/video: naming opens as soon as the finalize is sent — not after the whole review", () => {
    const onRecordingSaved = vi.fn();
    hook.state = { ...base, finalizing: true };
    render(<LiveCoachingPanel sessionId="s1" context="video" active onRecordingSaved={onRecordingSaved} />);
    expect(onRecordingSaved).toHaveBeenCalledTimes(1);
  });

  it("door (in person): naming still waits for the saved transcript — the next page is the review itself", () => {
    const onRecordingSaved = vi.fn();
    hook.state = { ...base, finalizing: true };
    render(<LiveCoachingPanel sessionId="s1" context="in_person" active onRecordingSaved={onRecordingSaved} />);
    expect(onRecordingSaved).not.toHaveBeenCalled();
  });

  it("once saved: says so, without pointing at a Generate button (it's Expert-only; the review is already written)", () => {
    hook.state = { ...base, transcriptSaved: true };
    const { container } = render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    expect(container.textContent).toMatch(/Transcript saved/);
    expect(container.textContent).not.toMatch(/Generate your growth review/);
  });
});
