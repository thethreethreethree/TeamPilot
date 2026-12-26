// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";

/**
 * A voice take whose save got no answer (sweep 2026-12-26). Enrolling sets the profile's voice reference, so a new take
 * replaces it: the line says it may have been enrolled and that recording again is safe. It said "Couldn't reach the
 * server. Check your connection and try again." The take's median is fixed here so Done always has a number to send.
 */
vi.mock("@/lib/coach/v5/voiceEnrollment", () => ({ deriveEnrollmentF0: () => ({ f0Hz: 118, frames: 40 }), MIN_VOICED_FRAMES: 20 }));

class MockAudioContext {
  sampleRate = 16000;
  destination = {};
  createMediaStreamSource() { return { connect() {} }; }
  createScriptProcessor() { return { connect() {}, disconnect() {}, onaudioprocess: null as unknown }; }
  createGain() { return { gain: { value: 0 }, connect() {} }; }
  close() { return Promise.resolve(); }
}

import { VoiceEnrollment } from "../VoiceEnrollment";

const SENTENCE = "The server did not answer, so your voice may or may not have been enrolled. Recording it again is safe: the newest take replaces the last.";

function serve(post: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
    init?.method === "POST" ? post() : Promise.resolve({ ok: true, json: async () => ({ enrolled: false, f0Hz: null }) })));
}
async function recordAndSend() {
  render(<VoiceEnrollment />);
  const start = (await screen.findByText("Start voice check")).closest("button")!;
  await waitFor(() => expect(start.disabled).toBe(false));
  await act(async () => { fireEvent.click(start); });
  await act(async () => { fireEvent.click(await screen.findByText("Done")); });
}

beforeEach(() => {
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop() {} }] })) } });
  vi.stubGlobal("AudioContext", MockAudioContext as unknown);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("VoiceEnrollment — a take with no answer", () => {
  it("the request never answered: the sentence, and Try again records a new take", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")));
    await recordAndSend();
    expect((await screen.findByRole("status")).textContent).toBe(SENTENCE);
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
  });
  it("a gateway page with no sentence says the same", async () => {
    serve(() => Promise.resolve({ ok: false, status: 502, json: async () => { throw new SyntaxError("html"); } }));
    await recordAndSend();
    expect((await screen.findByRole("status")).textContent).toBe(SENTENCE);
  });
  it("the route's refusal in words is shown as it is", async () => {
    serve(() => Promise.resolve({ ok: false, status: 503, json: async () => ({ error: "Voice enrollment isn't available yet — the update is still rolling out." }) }));
    await recordAndSend();
    expect((await screen.findByRole("status")).textContent).toBe("Voice enrollment isn't available yet — the update is still rolling out.");
  });
});
