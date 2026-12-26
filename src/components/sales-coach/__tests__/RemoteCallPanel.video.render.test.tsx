// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor, screen } from "@testing-library/react";

/**
 * C-CI-04: an uploaded video recording plays in a <video> (controls, playsInline, metadata only), so faces and shared
 * slides are seen; any other recording keeps the audio player. The video drives the same controls (play, skips).
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel } from "../RemoteCallPanel";

const WIRE = {
  remote: true, measurable: true, estimated: false, untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] }, averages: null,
};
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (extra: Record<string, unknown>) =>
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const body = url.endsWith("/stats") ? { ...WIRE, audioUrl: "https://example.test/call.mp4?sig=1", audioPreparing: false, audioUnchecked: false, ...extra } : { trims: [] };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  }));

describe("RemoteCallPanel — video recordings", () => {
  it("a video recording plays in a visible <video> with controls, inline, metadata only, and the skips drive it", async () => {
    serve({ audioIsVideo: true });
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    const v = container.querySelector("video")!;
    expect(container.querySelector("audio")).toBeNull();
    expect(v.getAttribute("src")).toBe("https://example.test/call.mp4?sig=1");
    expect(v.hasAttribute("controls")).toBe(true);
    expect(v.hasAttribute("playsinline")).toBe(true);
    expect(v.getAttribute("preload")).toBe("metadata");
    expect(v.getAttribute("controlslist")).toBe("nodownload");
    expect(v.className).toContain("max-h-[60vh]");
    v.play = vi.fn(() => Promise.resolve());
    v.currentTime = 40;
    fireEvent.timeUpdate(v);
    fireEvent.click(screen.getByRole("button", { name: /Back 15 seconds/ }));
    expect(v.currentTime).toBe(25);
  });
  it("a file stored as video with no picture shows no empty frame", async () => {
    serve({ audioIsVideo: true });
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    const v = container.querySelector("video")!;
    Object.defineProperty(v, "videoWidth", { value: 0, configurable: true });
    fireEvent.loadedMetadata(v);
    await waitFor(() => expect(container.querySelector("video")!.className).toBe("h-0 w-full"));
  });
  it("an audio recording, or an older server that doesn't say, keeps the audio player", async () => {
    serve({ audioIsVideo: false });
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    expect(container.querySelector("video")).toBeNull();
    cleanup();
    serve({});
    const again = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(again.container.querySelector("audio")).not.toBeNull());
    expect(again.container.querySelector("video")).toBeNull();
  });
});
