// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * How the prospect is heard on a phone or video call (review 2026-12-17). A call in this browser shares its tab; a call
 * on a cellphone has no tab, so the rep can say it is on speaker next to the computer, and the mic then records both
 * people (the live hook stops forcing every line to the rep). Start must pass exactly one of the two to the hook.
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

const ready = () => {
  fireEvent.click(screen.getByLabelText(/in-ear earpiece/));
  const boxes = screen.getAllByRole("checkbox");
  fireEvent.click(boxes[boxes.length - 1]!); // the recording consent
};
const share = (on: boolean) => {
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: on ? { getDisplayMedia: () => undefined } : undefined });
};

describe("LiveCoachingPanel: how the prospect is heard", () => {
  afterEach(() => {
    cleanup();
    share(false);
  });

  it("a browser that can share a tab: the tab is the default and Start asks for the call's audio", async () => {
    share(true);
    const start = vi.fn();
    hook.state = { ...base, start };
    render(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    expect((await screen.findByRole("radio", { name: /From the call's tab/ }) as HTMLInputElement).checked).toBe(true);
    ready();
    fireEvent.click(screen.getByRole("button", { name: /Start live coaching/ }));
    expect(start).toHaveBeenCalledWith({ callAudio: true, micHearsBoth: false });
  });

  it("a phone on speaker: Start records both from the mic, with no tab share", async () => {
    share(true);
    const start = vi.fn();
    hook.state = { ...base, start };
    render(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    fireEvent.click(await screen.findByRole("radio", { name: /on speaker next to this computer/ }));
    ready();
    fireEvent.click(screen.getByRole("button", { name: /Start live coaching/ }));
    expect(start).toHaveBeenCalledWith({ callAudio: false, micHearsBoth: true });
  });

  it("a browser that can't share a tab: no tab option, the speaker is the default, and it says why", () => {
    share(false);
    const start = vi.fn();
    hook.state = { ...base, start };
    render(<LiveCoachingPanel sessionId="s1" context="video" active />);
    expect(screen.queryByRole("radio", { name: /From the call's tab/ })).toBeNull();
    expect((screen.getByRole("radio", { name: /on speaker next to this computer/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/can't share a call's tab/)).toBeTruthy();
    ready();
    fireEvent.click(screen.getByRole("button", { name: /Start live coaching/ }));
    expect(start).toHaveBeenCalledWith({ callAudio: false, micHearsBoth: true });
  });

  it("just me: neither the tab nor the speaker", async () => {
    share(true);
    const start = vi.fn();
    hook.state = { ...base, start };
    render(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    fireEvent.click(await screen.findByRole("radio", { name: /Just me/ }));
    ready();
    fireEvent.click(screen.getByRole("button", { name: /Start live coaching/ }));
    expect(start).toHaveBeenCalledWith({ callAudio: false, micHearsBoth: false });
  });

  it("in person: no choice is shown", () => {
    hook.state = { ...base };
    render(<LiveCoachingPanel sessionId="s1" context="in_person" active />);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("while a speakerphone call is live, the rep is told how to keep both sides clear", async () => {
    share(true);
    hook.state = { ...base, status: "live" };
    const { rerender } = render(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    hook.state = { ...base, status: "idle" };
    rerender(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    fireEvent.click(await screen.findByRole("radio", { name: /on speaker next to this computer/ }));
    hook.state = { ...base, status: "live" };
    rerender(<LiveCoachingPanel sessionId="s1" context="phone" active />);
    expect(screen.getByText(/Recording both sides from this computer's mic/)).toBeTruthy();
  });
});
