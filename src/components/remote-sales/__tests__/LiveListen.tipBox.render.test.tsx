// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LiveListen } from "../LiveListen";

/**
 * C-CI-34 (2027-01-02): the tip box shows once a listen is on the call's record and audio is arriving, and goes when
 * listening stops; it isn't offered before Listen is pressed.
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

beforeEach(() => {
  appended = 0;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

describe("the tip box in the listen panel", () => {
  it("is offered while listening and gone after Stop", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      return new Response(JSON.stringify({ chunks: 2 }));
    }));
    render(<LiveListen sessionId="s1" />);
    expect(screen.queryByLabelText(/Tip for the rep/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(appended).toBe(2));
    await waitFor(() => expect(screen.getByLabelText(/Tip for the rep/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Stop/ }));
    await waitFor(() => expect(screen.queryByLabelText(/Tip for the rep/)).toBeNull());
  });
});

describe("cross-exam round 69: when the tip box is not offered", () => {
  it("not while the listen is still being put on the call's record", async () => {
    let posted = false;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted = true; return new Promise<Response>(() => undefined); }
      return Promise.resolve(new Response(JSON.stringify({ chunks: 0 })));
    }));
    render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(posted).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText(/Tip for the rep/)).toBeNull();
  });
  it("gone once the call is no longer live, even while its last seconds play", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
      const m = /seq=(\d+)/.exec(u);
      if (m) return chunkRes(Number(m[1]));
      return new Response(JSON.stringify({ chunks: 2 }));
    }));
    const { rerender } = render(<LiveListen sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(screen.getByLabelText(/Tip for the rep/)).toBeTruthy());
    rerender(<LiveListen sessionId="s1" live={false} />);
    await waitFor(() => expect(screen.queryByLabelText(/Tip for the rep/)).toBeNull());
  });
});
