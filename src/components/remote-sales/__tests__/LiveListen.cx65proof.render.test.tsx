// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { LiveListen } from "../LiveListen";
import { holdForRecording } from "@/lib/recordingHold";

/** Cross-exam round 65: the update hold (<body data-recording>) and the two states that never end. */
class FakeSB extends EventTarget {
  mode = "segments";
  private n = 0;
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
  delete document.body.dataset.recording;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

const chunkOf = (seq: number, next?: number) => new Response(new Uint8Array([seq % 256]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0", ...(next !== undefined ? { "X-Next-Seq": String(next) } : {}) } });
function stub(head: () => Response, chunk: (seq: number) => Response = (s) => chunkOf(s)) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const m = /seq=(\d+)/.exec(u);
    return m ? chunk(Number(m[1])) : head();
  }));
}

describe("LiveListen, cross-exam round 65", () => {
  it("stopping never clears the update hold a recorder took while it listened", async () => {
    vi.useFakeTimers();
    stub(() => new Response(JSON.stringify({ chunks: 0 })));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(document.body.dataset.recording).toBe("1"); // the listener took it
    // A recorder on the same page starts now (LiveCoachingPanel / useDoorRecorder / C.A.R.E voice mode, which is in the
    // root layout): every one of them writes the very same "1".
    // Since the fix each takes the shared hold.
    const recorder = holdForRecording();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    // The recorder is still recording: its hold must still be there, or VersionWatcher reloads mid-recording.
    expect(document.body.dataset.recording).toBe("1");
    recorder();
  });

  it("a listener who pauses the last seconds of an ended call is not left on 'still playing' holding every update", async () => {
    vi.useFakeTimers();
    let ended = false;
    let paused = false;
    stub(() => (ended ? new Response(JSON.stringify({ ended: true, error: "The call has ended." }), { status: 409 }) : new Response(JSON.stringify({ chunks: 3 }))));
    const { container } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    const audio = container.querySelector("audio")!;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => paused });
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    ended = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getByRole("status").textContent).toMatch(/Its last seconds are still playing/);
    paused = true;
    fireEvent.pause(audio);
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
    // Half an hour later, paused: "still playing" is false, and the hold keeps the app from ever updating.
    expect(screen.getByRole("status").textContent).not.toMatch(/still playing/);
    expect(document.body.dataset.recording).toBeUndefined();
  });

  it("a lost chunk that never arrives does not keep the listener 'still checking', holding updates, for the rest of the call", async () => {
    vi.useFakeTimers();
    // The route's count stops at the first missing chunk (orderedChunkSeqs), so after chunk 2 is lost it stays 2
    // however much of the call is stored after it, and the batch read stops there too.
    let heads = 0;
    stub(() => (heads++, new Response(JSON.stringify({ chunks: 2 }))), (s) => chunkOf(s, 2));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    for (let i = 0; i < 360; i++) await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    // 30 minutes of polling every 5 s with nothing to play, and nothing can ever be played past the gap.
    expect(heads).toBeLessThan(50);
    expect(document.body.dataset.recording).toBeUndefined();
  });
});
