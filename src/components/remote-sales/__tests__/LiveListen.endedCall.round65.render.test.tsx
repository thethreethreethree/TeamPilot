// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { LiveListen, STALL_LINE, STALL_STOP_LINE } from "../LiveListen";

/** Cross-exam round 65: the update hold (<body data-recording>) and the two states that never end. */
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
beforeEach(() => {
  delete document.body.dataset.recording;
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.body.dataset.recording; });

const chunkOf = (seq: number, next?: number) => new Response(new Uint8Array([seq % 256]), { headers: { "Content-Type": "audio/webm;codecs=opus", "X-Recording-Start": seq === 0 ? "1" : "0", ...(next !== undefined ? { "X-Next-Seq": String(next) } : {}) } });
function stub(head: () => Response, chunk: (seq: number) => Response = (s) => chunkOf(s)) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const m = /seq=(\d+)/.exec(u);
    return m ? chunk(Number(m[1])) : head();
  }));
}


// Cross-exam round 65: what the builder's fixes for a lost chunk and an ended call look like on screen.
describe("LiveListen, review round 65", () => {
  it("three minutes with no new audio stops with a true sentence, not at two", async () => {
    vi.useFakeTimers();
    stub(() => new Response(JSON.stringify({ chunks: 2 })), (s) => chunkOf(s, 2));
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(screen.queryByText(STALL_STOP_LINE)).toBeNull();
    expect(screen.getByText(STALL_LINE)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(65_000); });
    expect(screen.getByRole("status").textContent).toBe(STALL_STOP_LINE);
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
  });
  it("on a call that is no longer live, nothing is offered until someone had listened", () => {
    stub(() => new Response(JSON.stringify({ chunks: 0 })));
    const { container } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" live={false} />);
    expect(container.textContent).toBe("");
  });
  it("once the call is no longer live, a stopped listener keeps the sentence but is not offered Listen again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }), { status: 409 })));
    const { rerender } = render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    rerender(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" live={false} />);
    expect(screen.getByRole("status").textContent).toMatch(/The call has ended/);
    expect(screen.queryByRole("button", { name: /Listen/ })).toBeNull();
  });
});
