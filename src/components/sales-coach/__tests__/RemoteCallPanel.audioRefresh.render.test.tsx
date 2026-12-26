// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Review 2026-12-15: the call page signs its recording for an hour and the player had no error path, so a rep who came
 * back later and pressed play got a dead player. Pinned: a load error reads the stats again, plays the fresh link and
 * resumes where the rep was; a second error within two minutes says so instead of looping.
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

function serve() {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const body = url.endsWith("/stats")
      ? { ...WIRE, audioUrl: `https://example.test/call.mp3?sig=${++reads}`, audioPreparing: false, audioUnchecked: false }
      : { trims: [] };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  }));
  return () => reads;
}

describe("RemoteCallPanel — expired recording link", () => {
  it("a load error re-reads the stats, plays the fresh link and resumes at the same place", async () => {
    const reads = serve();
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=1"));
    const audio = container.querySelector("audio")!;
    audio.currentTime = 42;
    fireEvent.error(audio);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=2"));
    expect(reads()).toBe(2);
    const fresh = container.querySelector("audio")!;
    fresh.currentTime = 0;
    fireEvent.loadedMetadata(fresh);
    expect(fresh.currentTime).toBe(42);
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("a second error within two minutes says the recording can't play, without another read", async () => {
    const reads = serve();
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=1"));
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=2"));
    fireEvent.error(container.querySelector("audio")!);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t play the recording/);
    expect(reads()).toBe(2);
  });
  it("Try again on that line asks for a fresh link at once and resumes at the same place (2026-12-24 sweep)", async () => {
    const reads = serve();
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=1"));
    fireEvent.error(container.querySelector("audio")!);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=2"));
    container.querySelector("audio")!.currentTime = 30;
    fireEvent.error(container.querySelector("audio")!);
    const line = await screen.findByRole("alert");
    expect(line.textContent).not.toMatch(/Refresh/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/call.mp3?sig=3"));
    expect(reads()).toBe(3);
    const fresh = container.querySelector("audio")!;
    fresh.currentTime = 0;
    fireEvent.loadedMetadata(fresh);
    expect(fresh.currentTime).toBe(30);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
