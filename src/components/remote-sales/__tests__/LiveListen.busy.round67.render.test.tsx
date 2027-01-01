// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen, STALL_LINE, STALL_STOP_LINE, BUSY_LINE, BUSY_STOP_LINE } from "../LiveListen";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Supervisor round 67 (BROKEN 1): a run of 429s from the live-audio route is EloState being busy, not the rep's
 * recording stalling. It is said as busy after a minute, stops after 3 minutes timed from the run's first 429, and a
 * single 429 after real silence does not stop the listen with the busy sentence.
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

/** Heads: the first `ok` answer 2 chunks, then each later head answers `later(n)` (n counts from 1). */
function stub(ok: number, later: (n: number) => Response) {
  let heads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
    const m = /seq=(\d+)/.exec(u);
    if (m) return chunkRes(Number(m[1]));
    heads += 1;
    return heads <= ok ? new Response(JSON.stringify({ chunks: 2 })) : later(heads - ok);
  }));
  return () => heads;
}
const tooMany = () => new Response("{}", { status: 429 });

describe("supervisor round 67: busy is said as busy", () => {
  it("after a minute of 429s it says EloState is busy, not that the recording stalled, and keeps listening", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub(2, tooMany);
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(100_000); });
    const words = said();
    expect(words).toContain(BUSY_LINE);
    expect(words).not.toContain(STALL_LINE);
    expect(words).not.toContain(BUSY_STOP_LINE);
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
  });

  it("before a minute of 429s nothing is said yet", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub(2, tooMany);
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(said()).not.toContain(BUSY_LINE);
  });

  it("3 minutes of 429s from the run's first 429 stops with the busy sentence and gives the update hold back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub(2, tooMany);
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(200_000); });
    expect(said()).toContain(BUSY_STOP_LINE);
    expect(recordingHolds()).toBe(0);
  });

  it("an answer between 429s starts the busy run afresh", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Every third later head answers with one more chunk: audio keeps arriving, with 429s in between, for 8 minutes.
    // Timed from the very first 429 that is far past 3 minutes, but no run of 429s is, so the listen carries on.
    let chunks = 2;
    stub(2, (n) => (n % 3 === 0 ? new Response(JSON.stringify({ chunks: ++chunks })) : tooMany()));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(8 * 60_000); });
    expect(appended).toBeGreaterThan(5);
    const words = said();
    expect(words).not.toContain(BUSY_STOP_LINE);
    expect(words).not.toContain(STALL_STOP_LINE);
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
  });

  it("the busy line goes once the call's audio arrives again, and 2.5 minutes of 429s is not yet a stop (cross-exam round 68)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let open = false;
    let chunks = 2;
    stub(2, () => (open ? new Response(JSON.stringify({ chunks: ++chunks })) : tooMany()));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(150_000); });
    expect(said()).toContain(BUSY_LINE);
    expect(said()).not.toContain(BUSY_STOP_LINE);
    open = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(said()).not.toContain(BUSY_LINE);
    expect(screen.getByRole("button", { name: /Stop/ })).toBeTruthy();
  });

  it("before any audio arrives, 3 minutes of 429s on the first check stop with the busy sentence", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub(0, tooMany);
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(said()).not.toContain(BUSY_STOP_LINE);
    await act(async () => { await vi.advanceTimersByTimeAsync(150_000); });
    expect(said()).toContain(BUSY_STOP_LINE);
    expect(recordingHolds()).toBe(0);
  });
});
