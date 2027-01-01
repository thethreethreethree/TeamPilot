// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({}) } }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { SessionRecordingUpload } from "../SessionRecordingUpload";

/** Supervisor round 68: a call whose recording was deleted takes no recording again, so the card says so instead. */
afterEach(cleanup);

describe("upload card on a call whose recording was deleted", () => {
  it("says it can't take another and where to upload instead; no upload or re-transcribe is offered", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} hasSavedRecording recordingRemoved />);
    expect(screen.getByRole("status").textContent).toBe(
      "This call's recording was deleted, so it can't take another one. To review a recording of this call, start a new call and upload it there.",
    );
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(document.querySelector("input[type=file]")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("a call with its recording still offers the upload", () => {
    render(<SessionRecordingUpload sessionId="s1" onLabeled={() => {}} />);
    expect(screen.queryAllByRole("button").length).toBeGreaterThan(0);
  });
});
