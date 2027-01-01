// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { LiveListen, NO_AUDIO_LINE, STALL_LINE } from "../LiveListen";
import { holdForRecording } from "@/lib/recordingHold";

/**
 * Supervisor round 64 (its probes, turned around): a call with no stored audio stops after 45 s with a true sentence
 * and never says "press play"; a "too many requests" while catching up carries on from that chunk; a call that ends
 * while its audio plays lets the loaded audio finish before the sentence.
 */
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
let playCalls: number[] = [];
let chunkFetches = 0;
let pauses = 0;
beforeEach(() => {
  chunkFetches = 0; playCalls = []; pauses = 0;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => { playCalls.push(chunkFetches); return Promise.resolve(); });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => { pauses += 1; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function stub(head: () => Response, chunk?: (seq: number) => Response) {
  let heads = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
    const m = /seq=(\d+)/.exec(u);
    if (!m) { heads += 1; return head(); }
    chunkFetches += 1;
    const seq = Number(m[1]);
    return chunk ? chunk(seq) : new Response(new Uint8Array([seq % 256]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0" } });
  }));
  return () => heads;
}

describe("LiveListen, supervisor round 64", () => {
  it("a live call with no stored audio stops after 45 seconds with a true sentence, and never says press play", async () => {
    vi.useFakeTimers();
    const heads = stub(() => new Response(JSON.stringify({ chunks: 0 })));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByRole("status").textContent).toBe("Waiting for the call's first audio…");
    expect(document.body.textContent).not.toMatch(/press play/i);
    for (let i = 0; i < 24; i++) await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(heads()).toBe(9);
    expect(screen.getByRole("status").textContent).toBe(NO_AUDIO_LINE);
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("a too-many-requests while catching up carries on from that chunk, not from the start", async () => {
    vi.useFakeTimers();
    let limited = true;
    const asked: number[] = [];
    stub(() => new Response(JSON.stringify({ chunks: 50 })), (seq) => {
      asked.push(seq);
      if (seq === 30 && limited) { limited = false; return new Response(JSON.stringify({ error: "Too many requests just now." }), { status: 429 }); }
      return new Response(new Uint8Array([1]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0" } });
    });
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(asked.at(-1)).toBe(30);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(asked.filter((s) => s === 0)).toHaveLength(1); // never from the start again
    expect(asked.filter((s) => s === 30)).toHaveLength(2);
    expect(asked.at(-1)).toBe(49);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("when the call ends while its audio plays, the loaded audio finishes before the sentence", async () => {
    vi.useFakeTimers();
    let ended = false;
    stub(() => ended ? new Response(JSON.stringify({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }), { status: 409 }) : new Response(JSON.stringify({ chunks: 3 })));
    const { container } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    const audio = container.querySelector("audio")!;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => false });
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(playCalls.length).toBe(1);
    const before = pauses;
    ended = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(pauses).toBe(before);
    expect(screen.getByRole("status").textContent).toMatch(/The call has ended.*Its last seconds are still playing\./);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    fireEvent.ended(audio);
    expect(screen.getByRole("status").textContent).toBe("The call has ended. Its recording plays on this page once it is saved.");
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
  });

  it("a call that ends before its audio plays stops at once with the sentence", async () => {
    vi.useFakeTimers();
    stub(() => new Response(JSON.stringify({ ended: true, error: "The call has ended." }), { status: 409 }));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByRole("status").textContent).toBe("The call has ended.");
  });
});

const chunkOf = (seq: number, next?: number) => new Response(new Uint8Array([seq % 256]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0", ...(next !== undefined ? { "X-Next-Seq": String(next) } : {}) } });

describe("LiveListen, cross-exam round 64", () => {
  it("reads in batches: the next read starts where the route said", async () => {
    vi.useFakeTimers();
    const asked: number[] = [];
    stub(() => new Response(JSON.stringify({ chunks: 90 })), (seq) => (asked.push(seq), chunkOf(seq, Math.min(90, seq + 40))));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(asked).toEqual([0, 40, 80]);
    expect(playCalls.length).toBe(1);
  });

  it("a call that ends on a chunk read while its audio plays lets the audio finish", async () => {
    vi.useFakeTimers();
    let count = 2;
    let ended = false;
    stub(() => new Response(JSON.stringify({ chunks: count })), (seq) => (ended && seq >= 2 ? new Response(JSON.stringify({ error: "The call has ended." }), { status: 409 }) : chunkOf(seq)));
    const { container } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    Object.defineProperty(container.querySelector("audio")!, "paused", { configurable: true, get: () => false });
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    const before = pauses;
    count = 3;
    ended = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(pauses).toBe(before);
    expect(screen.getByRole("status").textContent).toMatch(/Its last seconds are still playing/);
  });

  it("says when no new audio has come for a minute, and stops saying it when audio comes again", async () => {
    vi.useFakeTimers();
    let count = 2;
    stub(() => new Response(JSON.stringify({ chunks: count })));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000); });
    expect(screen.queryByText(STALL_LINE)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText(STALL_LINE)).toBeTruthy();
    count = 3;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.queryByText(STALL_LINE)).toBeNull();
  });

  it("while waiting for the first audio, three failed checks in a row stop with an alert", async () => {
    vi.useFakeTimers();
    let heads = 0;
    stub(() => (heads++ === 0 ? new Response(JSON.stringify({ chunks: 0 })) : new Response("{}", { status: 503 })));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_100); });
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(screen.getByRole("alert").textContent).toBe("Listening stopped: the call's audio couldn't be reached. Listen again to retry.");
  });

  it("a signed-out check says to sign in, even with no reason in the answer", async () => {
    stub(() => new Response("", { status: 401 }));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Your sign-in has ended. Sign in again to listen.");
  });

  it("a chunk not there yet on a later read is retried, not the end of listening", async () => {
    vi.useFakeTimers();
    let count = 1;
    let missing = true;
    stub(() => new Response(JSON.stringify({ chunks: count })), (seq) => (seq === 1 && missing ? ((missing = false), new Response("{}", { status: 404 })) : chunkOf(seq)));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    count = 2;
    await act(async () => { await vi.advanceTimersByTimeAsync(10_100); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("a paused player is trimmed behind the newest audio, not behind where it stopped", async () => {
    vi.useFakeTimers();
    let count = 8;
    const removed: Array<[number, number]> = [];
    const spy = vi.spyOn(FakeSB.prototype, "remove").mockImplementation(function (this: FakeSB, ...args: unknown[]) { const [a, b] = args as [number, number]; removed.push([a, b]); setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); });
    stub(() => new Response(JSON.stringify({ chunks: count })));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    // Started at 118 (8 chunks of 15 s, 2 s behind), then paused there while 8 more chunks came (jsdom's player is paused).
    count = 16;
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(removed.at(-1)).toEqual([0, 210]);
    spy.mockRestore();
  });

  it("played again after a long pause, it jumps to the call as it is now", async () => {
    vi.useFakeTimers();
    stub(() => new Response(JSON.stringify({ chunks: 8 })));
    const { container } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    const audio = container.querySelector("audio")!;
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    audio.currentTime = 10; // 8 chunks of 15 s buffered: the newest audio ends at 120
    fireEvent.play(audio);
    expect(audio.currentTime).toBe(118);
    audio.currentTime = 100;
    fireEvent.play(audio);
    expect(audio.currentTime).toBe(100);
  });
});

describe("the update waits while someone listens (supervisor round 64)", () => {
  it("takes the recording mark, frees it on Stop and lets the held update go; a mark someone else holds is left alone", async () => {
    vi.useFakeTimers();
    stub(() => new Response(JSON.stringify({ chunks: 2 })));
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(document.body.dataset.recording).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).toHaveBeenCalledTimes(1);
    // A call being recorded on this page holds it too (cross-exam round 65): Stop leaves that hold and its mark alone.
    const other = holdForRecording();
    fireEvent.click(screen.getByRole("button", { name: "Listen again" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(document.body.dataset.recording).toBe("1");
    expect(freed).toHaveBeenCalledTimes(1);
    other();
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).toHaveBeenCalledTimes(2);
    window.removeEventListener("elostate:recording-ended", freed);
  });
});
