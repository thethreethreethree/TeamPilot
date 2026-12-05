// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/**
 * Field record 2026-11-01..04 (door health audit 2026-12-05): 18 iPhone DoorLog pitches captured ZERO bytes; 17 had the
 * mic track `ended` at Stop while its `onended` (attached at Record) never fired — the mic armed at tab entry had died
 * (iOS ends it when the phone locks / the app backgrounds) and was reused. Gate: Record re-acquires a dead mic and
 * records on the live one; if no live mic can be had, start() refuses instead of recording nothing.
 */
type Track = { readyState: string; stop: ReturnType<typeof vi.fn>; clone: () => Track; enabled: boolean; onended: null; onmute: null; onunmute: null };
const mkTrack = (): Track => {
  const t: Track = { readyState: "live", stop: vi.fn(), clone: () => t, enabled: true, onended: null, onmute: null, onunmute: null };
  return t;
};
const recorders: Array<{ stream: { id: number } }> = [];
class FakeRecorder {
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/mp4";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  requestData = vi.fn();
  constructor(public stream: { id: number }) { recorders.push(this); }
  start() { this.state = "recording"; }
  stop() { this.state = "inactive"; this.onstop?.(); }
  static isTypeSupported() { return true; }
}
let tracks: Track[];
let gum: ReturnType<typeof vi.fn>;
beforeEach(() => {
  recorders.length = 0;
  tracks = [];
  gum = vi.fn(async () => {
    const t = mkTrack();
    tracks.push(t);
    return { id: tracks.length, getAudioTracks: () => [t], getTracks: () => [t] };
  });
  vi.stubGlobal("MediaRecorder", FakeRecorder as unknown as typeof MediaRecorder);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: gum }, configurable: true });
  vi.stubGlobal("AudioContext", class {
    state = "running";
    createMediaStreamSource() { return { connect: vi.fn() }; }
    createAnalyser() { return { fftSize: 0, frequencyBinCount: 8, getByteFrequencyData: vi.fn() }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => vi.unstubAllGlobals());

import { useDoorRecorder } from "../useDoorRecorder";

describe("useDoorRecorder — a mic that died between doors", () => {
  it("a live armed mic is reused (no second prompt)", async () => {
    const { result } = renderHook(() => useDoorRecorder());
    await act(async () => { await result.current.arm(); });
    await act(async () => { expect(await result.current.start("r1")).toBe(true); });
    expect(gum).toHaveBeenCalledTimes(1);
    expect(recorders[0]!.stream.id).toBe(1);
  });
  it("Record after iOS ended the armed mic opens a fresh mic and records on it", async () => {
    const { result } = renderHook(() => useDoorRecorder());
    await act(async () => { await result.current.arm(); });
    tracks[0]!.readyState = "ended"; // phone locked between doors
    await act(async () => { expect(await result.current.start("r2")).toBe(true); });
    expect(gum).toHaveBeenCalledTimes(2);
    expect(tracks[0]!.stop).toHaveBeenCalled(); // the dead stream is released
    expect(recorders.at(-1)!.stream.id).toBe(2); // the recorder runs on the NEW stream, not the dead one
    const out = await act(async () => result.current.stop());
    expect(out.diag.trackReadyState).toBe("live");
  });
  it("if the fresh mic is not live either, Record refuses (no zero-audio pitch)", async () => {
    gum.mockImplementation(async () => {
      const t = mkTrack();
      t.readyState = "ended";
      tracks.push(t);
      return { id: tracks.length, getAudioTracks: () => [t], getTracks: () => [t] };
    });
    const { result } = renderHook(() => useDoorRecorder());
    await act(async () => { expect(await result.current.start("r3")).toBe(false); });
    expect(recorders).toHaveLength(0);
  });
});
