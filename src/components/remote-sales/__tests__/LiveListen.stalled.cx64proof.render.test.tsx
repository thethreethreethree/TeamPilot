// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen } from "../LiveListen";

/**
 * cx64 F2/F3/F4: what the listener is told when the call's audio does not arrive.
 *  F2 — the recorder uploads a chunk every 15 s, but the count is the run from chunk 0 with no gap (orderedChunkSeqs):
 *       one chunk whose upload failed twice (the rep's one retry) freezes the count for the rest of the call. The player
 *       then plays out what it has and sits silent, checking every 5 s for good, with no sentence at all.
 *  F3 — while nothing is stored yet, one failed check (a 503 blip) ends listening with an alert, where a playing run
 *       retries a blip quietly; and the wait says "press play" when there is nothing to play.
 *  F4 — the browser's buffer full (a paused or autoplay-blocked player is never trimmed) is reported as the call's audio
 *       not being reachable.
 */
let appended = 0;
let quota = false;
class FakeSB extends EventTarget {
  mode = "segments";
  n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer() {
    if (quota && this.n > 0) throw new DOMException("The SourceBuffer is full", "QuotaExceededError");
    this.n += 1; appended += 1; setTimeout(() => this.dispatchEvent(new Event("updateend")), 0);
  }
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

beforeEach(() => {
  appended = 0;
  quota = false;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("cx64: the call's audio not arriving", () => {
  it("F2: a count that stops growing for a minute of an active call is said, not left silent", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Chunk 2's upload was lost: 3, 4, 5… are stored, but the count from 0 with no gap stays 2 for the rest of the call.
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: 2 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    // Two minutes: eight chunks the recorder sent, none of which can be played.
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    const said = [...screen.queryAllByRole("status"), ...screen.queryAllByRole("alert")].map((e) => e.textContent ?? "").join(" ");
    expect(said).toMatch(/audio|behind|arriv|stopped/i);
  });

  it("F3: one failed check while nothing is stored yet is retried quietly, as it is once playing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let heads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      heads += 1;
      if (heads === 2) return new Response("{}", { status: 503 });
      return new Response(JSON.stringify({ chunks: heads >= 3 ? 1 : 0 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(heads).toBe(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("F3: while nothing is stored there is nothing to play, so the wait does not tell the listener to press play", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ chunks: 0 }))));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    const line = await screen.findByText(/Waiting for the call/);
    expect(line.textContent).not.toMatch(/press play/);
  });

  it("F4: a full buffer is not reported as the call's audio being unreachable", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 2;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: n }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    quota = true;
    n = 50;
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000); });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(/couldn't be reached/);
  });
});
