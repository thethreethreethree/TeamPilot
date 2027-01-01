// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";

/**
 * cx67 proof F4: round 66 made live listening's automatic stop (and the live and meeting coaches' Stop) give the recording
 * hold back quietly (announce: false), saying the held update "goes at its next quiet check". For a tab nobody touches
 * there is no next check. The idle countdown fires once while the hold is out, is refused, and is never armed again (it
 * re-arms only on a tap/scroll/key or when `stale` changes); the foreground poll only detects. So a manager who listened
 * to a call with hands off (the normal way to listen) and left the page when it ended is never updated, where before
 * round 66 the announced release updated them 1.5 s after the stop. Same shape as the outage case fixed in round 57.
 * FAILS today.
 */
const reload = vi.fn();
let VersionWatcher: typeof import("../VersionWatcher").VersionWatcher;
let holdForRecording: typeof import("@/lib/recordingHold").holdForRecording;
let IDLE: number;

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
  ({ VersionWatcher } = await import("../VersionWatcher"));
  IDLE = (await import("../VersionWatcher")).IDLE_AUTO_UPDATE_MS;
  ({ holdForRecording } = await import("@/lib/recordingHold"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "ok", build: { commit: "new" } }), { status: 200 })));
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  window.sessionStorage.clear();
  reload.mockClear();
  delete document.body.dataset.recording;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("VersionWatcher: an update held by a listen or recording that ended quietly", () => {
  it("applies once the untouched tab has been idle after the quiet release", async () => {
    render(<VersionWatcher />);
    const release = holdForRecording(); // listening, hands off
    await advance(10); // stale detected, banner
    await advance(IDLE + 10); // the idle countdown fires while held -> refused (correct)
    expect(reload).not.toHaveBeenCalled();
    act(() => release({ announce: false })); // the call ended; its sentence shows
    await advance(10 * 60_000); // nobody touches the tab for ten minutes
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("still leaves the stop's reason readable: no reload in the first seconds after a quiet release", async () => {
    render(<VersionWatcher />);
    const release = holdForRecording();
    await advance(10);
    await advance(IDLE - 5_000); // the countdown is 5 s from firing when the listen stops by itself
    act(() => release({ announce: false }));
    await advance(10_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it("control: an announced release (the listener's own Stop) applies at once", async () => {
    render(<VersionWatcher />);
    const release = holdForRecording();
    await advance(10);
    await advance(IDLE + 10);
    act(() => release());
    await advance(2_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a countdown refused while held is counted again, so a hold that ends with no event still updates the tab (cross-exam round 68)", async () => {
    render(<VersionWatcher />);
    document.body.dataset.recording = "1"; // held with no release event to come (the mark alone)
    await advance(10);
    await advance(IDLE + 10); // refused while held
    expect(reload).not.toHaveBeenCalled();
    delete document.body.dataset.recording; // no event
    await advance(IDLE + 2_000); // the re-counted countdown, then the 1.5 s "Updating…" beat
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
