// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen, GAP_LINE, GAP_STOP_LINE, NO_START_LINE, UNSUPPORTED_LINE } from "../LiveListen";

/**
 * Supervisor round 65: a hole in the call's stored audio is said as a hole; a call that ends mid-listen plays its last
 * seconds; a busy count waits; a long call says how far its catch-up is; a browser that can't play live says so first.
 */
let appended = 0;
let supported = true;
class FakeSB extends EventTarget {
  mode = "segments";
  n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer() { this.n += 1; appended += 1; setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
  remove() { setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
}
class FakeMS extends EventTarget {
  static isTypeSupported = () => supported;
  readyState = "open";
  constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0); }
  addSourceBuffer = () => new FakeSB();
  endOfStream() { this.readyState = "ended"; }
}
const chunkRes = (seq: number) => new Response(new Uint8Array([seq]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0" } });
const posted = () => new Response(JSON.stringify({ noted: true }), { status: 201 });
const said = () => [...screen.queryAllByRole("status"), ...screen.queryAllByRole("alert")].map((e) => e.textContent ?? "").join(" | ");

beforeEach(() => {
  appended = 0;
  supported = true;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

describe("supervisor round 65: the player", () => {
  it("a hole in the stored audio is said as a hole, then stops after 3 minutes with its own sentence", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: 2, gap: true }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(65_000); });
    expect(said()).toContain(GAP_LINE);
    expect(said()).not.toMatch(/recording may have stopped/);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(said()).toContain(GAP_STOP_LINE);
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
  });

  it("a call that ends mid-listen plays the chunks it still has, then says it ended with the last seconds playing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockReturnValue(false); // the audio is playing
    let heads = 0;
    const read: number[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      if (m) { read.push(Number(m[1])); return chunkRes(Number(m[1])); }
      heads += 1;
      return new Response(JSON.stringify(heads <= 2 ? { chunks: 2 } : { chunks: 3, ended: true, line: "The call has ended." }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(read).toContain(2);
    expect(appended).toBe(3);
    expect(said()).toMatch(/The call has ended\. Its last seconds are still playing\./);
  });

  it("a call whose recording is being put together (its chunks gone) plays out what is loaded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockReturnValue(false); // the audio is playing
    let heads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      heads += m ? 0 : 1;
      if (m) return heads > 2 ? new Response("{}", { status: 404 }) : chunkRes(Number(m[1]));
      return new Response(JSON.stringify(heads <= 2 ? { chunks: 2 } : { chunks: 4, ended: true, line: "The call has ended." }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(said()).toMatch(/Its last seconds are still playing/);
  });

  it("too many requests on the count waits and carries on, rather than stopping", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let heads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      heads += 1;
      return heads === 3 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify({ chunks: heads >= 4 ? 3 : 2 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(heads).toBe(3);
    expect(screen.queryByRole("button", { name: "Listen again" })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(heads).toBe(3); // held for the limit's minute, not the 5-second poll
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    await waitFor(() => expect(appended).toBe(3));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a long call says how far it has caught up from its start", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      if (m && Number(m[1]) === 50) await held;
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: 100 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    // Supervisor round 66: with how much has been read, since a long call is downloaded from its start.
    const line = await screen.findByText(/Catching up on the call from its start \(50%, 0 MB read so far\)/);
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toMatch(/a long call is downloaded first/);
    release();
    await waitFor(() => expect(appended).toBe(100));
  });

  it("a browser with no live playback says so before anything is read, with no Listen button", () => {
    vi.stubGlobal("MediaSource", undefined);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    render(<LiveListen sessionId="s1" />);
    expect(screen.getByRole("status").textContent).toBe(UNSUPPORTED_LINE);
    expect(screen.queryByRole("button", { name: /Listen/ })).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("audio in a form the browser can't play stops with that sentence and no Listen again that could never work", async () => {
    supported = false;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: 1 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(said()).toContain(UNSUPPORTED_LINE));
    expect(screen.queryByRole("button", { name: /Listen/ })).toBeNull();
  });

  it("a call whose first audio never arrives while later audio has says the start is missing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      return new Response(JSON.stringify({ chunks: 0, gap: true }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000); });
    expect(said()).toContain(NO_START_LINE);
  });

  it("a listen that stops by itself keeps its reason on screen: a waiting update is not told to reload at once (supervisor round 66)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const freed = vi.fn();
    window.addEventListener("elostate:recording-ended", freed);
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      return m ? chunkRes(Number(m[1])) : new Response(JSON.stringify({ chunks: 2, gap: true }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(185_000); });
    expect(said()).toContain(GAP_STOP_LINE);
    expect(document.body.dataset.recording).toBeUndefined();
    expect(freed).not.toHaveBeenCalled();
    // The listener's own Stop still lets the update go straight away.
    fireEvent.click(screen.getByRole("button", { name: "Listen again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(freed).toHaveBeenCalledTimes(1);
    window.removeEventListener("elostate:recording-ended", freed);
  });

  it("the stop lines for missing audio say to listen again in a few minutes, since the recorder keeps sending it", () => {
    for (const l of [GAP_STOP_LINE, NO_START_LINE]) {
      expect(l).toMatch(/keeps sending it for a few minutes more: Listen again then to check\./);
      expect(l).not.toMatch(/can't go past it\./);
    }
  });

  it("the catch-up line counts the audio read so far", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return posted();
      const m = /seq=(\d+)/.exec(u);
      if (!m) return new Response(JSON.stringify({ chunks: 100 }));
      const seq = Number(m[1]);
      if (seq === 50) await held;
      // 60 KB a chunk: chunks 0 to 49 are 3 MB.
      return new Response(new Uint8Array(60_000), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0" } });
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    expect(await screen.findByText(/\(50%, 3 MB read so far\)/)).toBeTruthy();
    release();
    await waitFor(() => expect(appended).toBe(100));
  });
});
