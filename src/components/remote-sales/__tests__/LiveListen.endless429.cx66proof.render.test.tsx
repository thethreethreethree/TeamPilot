// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen, STALL_LINE, BUSY_STOP_LINE } from "../LiveListen";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Cross-exam round 66, F3: a 429 on the count (or a batch) re-arms a 20-second wait and returns BEFORE the stall checks.
 * The route's limit is per IP (rateLimit.ts clientKey), shared by every listener in one office. While it keeps
 * answering 429, the player sits in "playing" with no new audio, no sentence and no end, and keeps the page's recording
 * hold, so the automatic update waits for as long as the tab is open. The same silence-means-stall rule should apply.
 */
let appended = 0;
class FakeSB extends EventTarget {
  mode = "segments";
  n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer() { this.n += 1; appended += 1; setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
  remove() { setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
}
class FakeMS extends EventTarget {
  static isTypeSupported = () => true;
  readyState = "open";
  constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0); }
  addSourceBuffer = () => new FakeSB();
  endOfStream() { this.readyState = "ended"; }
}
const chunkRes = (seq: number) => new Response(new Uint8Array([seq]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0" } });
const said = () => [...screen.queryAllByRole("status"), ...screen.queryAllByRole("alert")].map((e) => e.textContent ?? "").join(" | ");

beforeEach(() => {
  appended = 0;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

describe("cross-exam round 66 F3: a count that keeps answering 429 never ends", () => {
  it("after the first audio, 10 minutes of 429s: something is said, and listening does not hold the update for ever", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let heads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      heads += 1;
      return heads <= 2 ? new Response(JSON.stringify({ chunks: 2 })) : new Response("{}", { status: 429 });
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(heads).toBeGreaterThan(3); // it kept asking, every 20 s (on the current code, for the whole 10 minutes)
    // Supervisor round 67: a run of 429s is said as EloState being busy and stops after 3 minutes, never as a stalled
    // recording.
    const words = said();
    expect(words).toContain(BUSY_STOP_LINE);
    expect(words).not.toContain(STALL_LINE);
    expect(recordingHolds()).toBe(0);
  });
});
