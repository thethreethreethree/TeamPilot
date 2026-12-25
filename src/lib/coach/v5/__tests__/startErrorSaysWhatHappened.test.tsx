// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useMeetingCoaching } from "../useMeetingCoaching";
import { useLiveCoaching } from "../useLiveCoaching";

/**
 * Starting meeting coaching says what happened in a sentence (2026-12-24). Before, no answer from the token request
 * showed the browser's "Failed to fetch", and an answer cut off showed "Unexpected end of JSON input".
 */
afterEach(() => {
  vi.unstubAllGlobals();
});

function stubMic() {
  const track = { stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), muted: false, readyState: "live", kind: "audio" };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => stream), getDisplayMedia: vi.fn(async () => stream) } });
}

describe("meeting coaching start", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server. Check your connection and try again."],
    ["an answer cut off", () => Promise.resolve(new Response("{\"token\": \"ab", { status: 200 })), "Couldn't start meeting coaching. Try again."],
  ] as Array<[string, () => Promise<Response>, string]>)("%s says it in a sentence", async (_l, token, said) => {
    stubMic();
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("realtime-token") ? token() : new Response("{}"))));
    const { result } = renderHook(() => useMeetingCoaching("s1", "meeting"));
    await act(async () => {
      await (result.current as unknown as { start: (r?: boolean) => Promise<void> }).start();
    });
    await waitFor(() => expect((result.current as unknown as { error: string | null }).error).toBe(said));
  });
});

describe("live coaching start", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch")), "Couldn't reach the server. Check your connection and try again."],
    ["an answer cut off", () => Promise.resolve(new Response("{\"token\": \"ab", { status: 200 })), "Couldn't start live coaching. Try again."],
  ] as Array<[string, () => Promise<Response>, string]>)("%s says it in a sentence", async (_l, token, said) => {
    stubMic();
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("realtime-token") ? token() : new Response("{}"))));
    const { result } = renderHook(() => useLiveCoaching("s1"));
    await act(async () => {
      await (result.current as unknown as { start: () => Promise<void> }).start();
    });
    await waitFor(() => expect((result.current as unknown as { error: string | null }).error).toBe(said));
  });
});

