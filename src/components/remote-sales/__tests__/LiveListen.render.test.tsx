// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen, mediaTypeFor } from "../LiveListen";

/**
 * Listen in on a live call (C-CI-34, 2026-12-26). Pins: a browser with no Media Source for the call's audio says so and
 * fetches nothing more; the chunks are appended in order and playback starts near the newest; a chunk that starts a
 * recording opens a fresh source; an ended call stops with its sentence; repeated failures stop with an alert.
 */
type Appended = { ms: number; bytes: number[] };
let appended: Appended[] = [];
let sources = 0;
let removed: Array<[number, number]> = [];
class FakeSB extends EventTarget {
  mode = "segments";
  constructor(private ms: number) { super(); }
  private n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer(b: ArrayBuffer) {
    this.n += 1;
    appended.push({ ms: this.ms, bytes: Array.from(new Uint8Array(b)) });
    setTimeout(() => this.dispatchEvent(new Event("updateend")), 0);
  }
  remove(from: number, to: number) { removed.push([from, to]); setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
}
class FakeMS extends EventTarget {
  static isTypeSupported = vi.fn(() => true);
  readyState = "open";
  id = ++sources;
  constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0); }
  addSourceBuffer = vi.fn(() => new FakeSB(this.id));
  endOfStream() { this.readyState = "ended"; }
}

function stub(opts: { chunks: () => number; start?: number[]; headFail?: () => number | null; type?: string }) {
  const got: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
    got.push(u);
    const m = /seq=(\d+)/.exec(u);
    if (!m) {
      const fail = opts.headFail?.() ?? null;
      if (fail === 409) return new Response(JSON.stringify({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }), { status: 409 });
      if (fail) return new Response("{}", { status: fail });
      return new Response(JSON.stringify({ chunks: opts.chunks() }));
    }
    const seq = Number(m[1]);
    return new Response(new Uint8Array([seq]), { headers: { "Content-Type": opts.type ?? "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 || opts.start?.includes(seq) ? "1" : "0" } });
  }));
  return got;
}

beforeEach(() => {
  appended = [];
  removed = [];
  sources = 0;
  FakeMS.isTypeSupported.mockReturnValue(true);
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("LiveListen", () => {
  it("names the codec a recorder's plain type leaves out", () => {
    expect(mediaTypeFor("audio/webm")).toBe('audio/webm; codecs="opus"');
    expect(mediaTypeFor("audio/webm;codecs=opus")).toBe("audio/webm;codecs=opus");
    expect(mediaTypeFor("audio/mp4")).toBe('audio/mp4; codecs="mp4a.40.2"');
  });
  it("a browser that can't play the call's audio live says so and reads nothing more", async () => {
    FakeMS.isTypeSupported.mockReturnValue(false);
    const got = stub({ chunks: () => 3 });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    expect(await screen.findByText(/can't play the call while it is live/)).toBeTruthy();
    expect(got.filter((u) => u.includes("seq="))).toEqual(["/api/coach/remote/s1/live-audio?batch=1&seq=0&until=3"]); // cross-exam round 64: read in batches; round 65: no further than the stored count
    expect(appended).toEqual([]);
  });
  it("appends the chunks in order and starts playing near the newest", async () => {
    stub({ chunks: () => 3 });
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>;
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended.map((a) => a.bytes[0])).toEqual([0, 1, 2]));
    await waitFor(() => expect(play).toHaveBeenCalled());
    const audio = document.querySelector("audio")!;
    expect(audio.currentTime).toBe(43);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });
  it("a chunk that starts a recording opens a fresh source from it", async () => {
    stub({ chunks: () => 4, start: [2] });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended.map((a) => [a.ms, a.bytes[0]])).toEqual([[1, 0], [1, 1], [2, 2], [2, 3]]));
  });
  it("picks up chunks stored after it started", async () => {
    let n = 2;
    stub({ chunks: () => n });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(2));
    n = 4;
    await waitFor(() => expect(appended.map((a) => a.bytes[0])).toEqual([0, 1, 2, 3]), { timeout: 7000 });
  }, 10000);
  it("an ended call stops with the route's sentence, as a status", async () => {
    let ended = false;
    stub({ chunks: () => 1, headFail: () => (ended ? 409 : null) });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(1));
    ended = true;
    const line = await screen.findByText(/The call has ended/, {}, { timeout: 7000 });
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
  }, 10000);
  it("a call it may not hear stops with the route's sentence as an alert", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ withheld: true, error: "Part of this call has been cut, so it isn't played live." }), { status: 403 })));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    const line = await screen.findByText(/has been cut/);
    expect(line.getAttribute("role")).toBe("alert");
  });
  it("three failed checks in a row stop listening with an alert; one blip does not", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let fails = 0;
    let failing = false;
    stub({ chunks: () => 1, headFail: () => (failing ? (fails++, 503) : null) });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(1));
    failing = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(fails).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_200); });
    expect(fails).toBe(3);
    expect(screen.getByRole("alert").textContent).toMatch(/Listening stopped/);
  });
  it("Stop tears the source down and stops checking", async () => {
    const got = stub({ chunks: () => 1 });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(1));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    const before = got.length;
    await new Promise((r) => setTimeout(r, 5_300));
    expect(got.length).toBe(before);
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  }, 10000);
  it("drops audio long behind the newest while it catches up, and keeps the last half minute (round 63 mutation)", async () => {
    stub({ chunks: () => 5 });
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(5));
    // Five chunks are 75 s of audio: the first 45 s go, the newest 30 s stay. Four (60 s) dropped nothing.
    await waitFor(() => expect(removed).toEqual([[0, 45]]));
  });
  it("a call that ends between the count and a chunk's read stops with the route's sentence, as a status (round 63 mutation)", async () => {
    let counts = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      if (!/seq=/.test(u)) return new Response(JSON.stringify({ chunks: ++counts > 1 ? 2 : 1 }));
      if (/seq=0/.test(u)) return new Response(new Uint8Array([0]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": "1" } });
      return new Response(JSON.stringify({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }), { status: 409 });
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toHaveLength(1));
    // The next check counts a second chunk, and reading it finds the call ended.
    const line = await screen.findByText(/The call has ended/, {}, { timeout: 7000 });
    expect(line.getAttribute("role")).toBe("status");
  }, 10000);
});
