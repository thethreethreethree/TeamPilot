// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { LiveListen } from "../LiveListen";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";
import { shouldForceReload } from "@/components/system/VersionWatcher";

class FakeSB extends EventTarget {
  mode = "segments"; private n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer() { this.n += 1; setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
  remove() { setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
}
class FakeMS extends EventTarget {
  static isTypeSupported = vi.fn(() => true);
  readyState = "open";
  constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0); }
  addSourceBuffer = vi.fn(() => new FakeSB());
  endOfStream() { this.readyState = "ended"; }
}
beforeEach(() => {
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (u: string) => /seq=/.test(u)
    ? new Response(new Uint8Array([1]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": /seq=0$/.test(u) ? "1" : "0" } })
    : new Response(JSON.stringify({ chunks: 4 }))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("sup64: an update deployed while a manager listens", () => {
  it("the idle auto-update is held while the call is being listened to", async () => {
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy(); // listening
    const recordingActive = document.body.dataset.recording === "1";
    const reload = shouldForceReload({ baked: "old", live: "new", alreadyTriedThisCommit: false, recordingActive, unsentTyping: hasUnsentTyping() });
    expect(reload).toBe(false);
  });
});
