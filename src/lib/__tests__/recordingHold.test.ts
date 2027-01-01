// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { holdForRecording, recordingHolds } from "../recordingHold";

/** Cross-exam round 65: one call ending never clears another call's hold on the automatic update. */
afterEach(() => { delete document.body.dataset.recording; });

describe("the page's recording hold", () => {
  it("the mark stays until the last hold is given back, and only then is the update let go", () => {
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    const a = holdForRecording();
    const b = holdForRecording();
    expect(document.body.dataset.recording).toBe("1");
    a();
    expect(document.body.dataset.recording).toBe("1");
    expect(freed).not.toHaveBeenCalled();
    b();
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(recordingHolds()).toBe(0);
    window.removeEventListener("elostate:recording-ended", freed);
  });
  it("giving a hold back twice counts once", () => {
    const a = holdForRecording();
    const b = holdForRecording();
    a();
    a();
    expect(document.body.dataset.recording).toBe("1");
    b();
    expect(recordingHolds()).toBe(0);
  });
  it("a quiet give-back lifts the mark without letting the update go now", () => {
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    holdForRecording()({ announce: false });
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).not.toHaveBeenCalled();
    window.removeEventListener("elostate:recording-ended", freed);
  });
});
