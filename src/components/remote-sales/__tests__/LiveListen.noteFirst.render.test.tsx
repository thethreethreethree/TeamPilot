// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { LiveListen } from "../LiveListen";

/** Review round 64: starting to listen goes on the call's record for its rep first; nothing is read without it. */
// Supervisor round 65: Listen is offered only where the browser can play a live stream, so these tests give it one.
class FakeMS extends EventTarget {
  static isTypeSupported = () => true;
  readyState = "open";
  addSourceBuffer() { return new EventTarget(); }
}
beforeEach(() => { vi.stubGlobal("MediaSource", FakeMS); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.body.dataset.recording;
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const press = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Listen" }));
  await flush();
  await flush();
};

describe("Listen puts it on the call first", () => {
  it("the first request is the start, a POST to the call's live audio", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ chunks: 0 })));
    vi.stubGlobal("fetch", f);
    render(<LiveListen sessionId="s1" />);
    await press();
    const calls = f.mock.calls as unknown as Array<[string, RequestInit?]>;
    expect(calls[0]?.[0]).toBe("/api/coach/remote/s1/live-audio");
    expect(calls[0]?.[1]?.method).toBe("POST");
    expect(calls[1]?.[1]?.method).toBeUndefined();
  });
  it("a start that couldn't be written stops with an alert and reads no audio", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", f);
    render(<LiveListen sessionId="s1" />);
    await press();
    expect(screen.getByRole("alert").textContent).toMatch(/couldn't put it on the call for its rep to see/);
    expect(f).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Listen again" })).toBeTruthy();
  });
  it("no answer at all stops the same way", async () => {
    const f = vi.fn(async () => { throw new TypeError("offline"); });
    vi.stubGlobal("fetch", f);
    render(<LiveListen sessionId="s1" />);
    await press();
    expect(screen.getByRole("alert").textContent).toMatch(/Listening didn't start/);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("a call that ended before the start says so as a status, with the route's sentence", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ended: true, error: "The call has ended. Its recording plays on this page once it is saved." }), { status: 409 })));
    render(<LiveListen sessionId="s1" />);
    await press();
    expect(screen.getByRole("status").textContent).toBe("The call has ended. Its recording plays on this page once it is saved.");
  });
  it("tells the listener the rep sees that they listened", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<LiveListen sessionId="s1" />);
    expect(screen.getByText(/Its rep sees on this call that you listened/)).toBeTruthy();
    // Review round 64's open point: the customer is heard only when the rep's recorder takes in their side.
    expect(screen.getByText(/the customer too when the rep shared the call's tab or has the phone on speaker, otherwise only the rep/)).toBeTruthy();
  });
});
