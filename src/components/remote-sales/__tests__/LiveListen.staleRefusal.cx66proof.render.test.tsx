// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { LiveListen } from "../LiveListen";
import { recordingHolds } from "@/lib/recordingHold";

/**
 * Cross-exam round 66, F1: a run's refusal is read (r.json(), an await) AFTER its run-id check, and then stop()/finish()
 * act on whatever run is current. A listener who pressed Stop and then Listen again while the old run's refusal body was
 * still being read has the NEW run torn down and the OLD run's sentence shown.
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

describe("cross-exam round 66 F1: an old run's refusal must not stop the new run", () => {
  it("Stop, then Listen again while the old run's 403 body is still arriving: the new run keeps playing", async () => {
    let releaseOld: () => void = () => {};
    const oldBody = new Promise<void>((r) => { releaseOld = r; });
    let heads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      heads += 1;
      if (heads === 1) {
        // The first run's count: refused (e.g. a trim just added), with a body that is slow to arrive.
        const r = new Response("{}", { status: 403 });
        Object.defineProperty(r, "json", { value: () => oldBody.then(() => ({ error: "OLD RUN'S REFUSAL" })) });
        return r;
      }
      return new Response(JSON.stringify({ chunks: 2 }));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(heads).toBe(1));
    // The listener gives up on the slow start and tries again.
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Listen again" }));
    await waitFor(() => expect(appended).toBe(2)); // the new run is playing
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    // Now the old run's refusal body arrives.
    await act(async () => { releaseOld(); await new Promise((r) => setTimeout(r, 20)); });
    expect(said()).not.toContain("OLD RUN'S REFUSAL");
    expect(screen.queryByRole("button", { name: "Listen again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(recordingHolds()).toBe(1); // the new run still holds the update
  });
});
