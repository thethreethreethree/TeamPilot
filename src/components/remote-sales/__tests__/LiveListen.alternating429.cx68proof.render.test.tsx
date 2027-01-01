// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen, BUSY_LINE } from "../LiveListen";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Cross-exam round 68: the count (head) and the chunk reads share one rate-limit bucket (remote-live-audio, sliding
 * window, keyed by IP). When the bucket is kept near full (several listeners behind one office IP), the count can
 * answer 200 while the batch right after it answers 429, every time. Round 67 clears busySince on the count's 200, so
 * each batch 429 starts a fresh "busy run" and the 3-minute stop is never reached; busy() also returns before the
 * stall check, so lastNew never stops it either. Before round 67 the same pattern stopped after 3 minutes (quiet was
 * timed from lastNew). The listen never ends, says nothing, and keeps the update hold for as long as the tab is open.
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

describe("cross-exam round 68: count 200 + batch 429 forever", () => {
  it("after playing: stops (with some sentence) within 10 minutes and gives the update hold back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let batches = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) {
        batches += 1;
        // The first two reads (start + first tick) land; every later batch is refused by the limit.
        return batches <= 2 ? chunkRes(Number(m[1])) : new Response("{}", { status: 429 });
      }
      return new Response(JSON.stringify({ chunks: 2 + batches })); // the rep's audio keeps arriving
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBeGreaterThanOrEqual(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(batches).toBeGreaterThan(5); // it kept asking
    expect(/Listening stopped/.test(said())).toBe(true);
    expect(recordingHolds()).toBe(0);
  });

  it("before any audio plays: the first-check path stops within 10 minutes too", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let batches = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      if (/seq=/.test(u)) { batches += 1; return new Response("{}", { status: 429 }); }
      return new Response(JSON.stringify({ chunks: 3 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(batches).toBeGreaterThan(5);
    expect(/Listening stopped/.test(said())).toBe(true);
    expect(recordingHolds()).toBe(0);
  });

  // Low: busy() only says BUSY_LINE once r.started, and busyCheck() (before the first audio) never sets state, so a run
  // of 429s before anything plays (or while a long call is caught up, started=false) shows "Connecting to the call…"
  // for the whole 3 minutes, then stops. The commit says a run of 429s is said as busy after a minute.
  it("a run of 429s before any audio plays is said as busy after a minute (low)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      return new Response("{}", { status: 429 });
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100_000); });
    expect(said()).toContain(BUSY_LINE);
  });
});
