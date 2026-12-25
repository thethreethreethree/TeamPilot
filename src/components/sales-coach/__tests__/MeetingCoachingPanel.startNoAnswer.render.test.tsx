// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor B2 (round 27). Starting a coached meeting with no answer said "check before starting again", but the
 * meetings list below was never read again, so the session that may exist did not show and the person started a second.
 * The list now reads again on no answer (the real MeetingHistoryList, not a stub, so the read itself is counted).
 */
vi.mock("@/lib/coach/v5/useMeetingCoaching", () => ({
  useMeetingCoaching: () => ({
    status: "idle", recordingSaved: null, error: null, micLevel: 0, partial: "", turns: [], currentCue: null,
    cueStatus: "idle", autoCoach: false, setAutoCoach: () => {}, requestCue: () => {}, markNearingEnd: () => {},
    start: async () => {}, stop: () => {},
  }),
}));
vi.mock("@/components/sales-coach/MeetingTrendTile", () => ({ MeetingTrendTile: () => null }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { MeetingCoachingPanel } from "../MeetingCoachingPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MeetingCoachingPanel: a start with no answer", () => {
  it("reads the meetings list again, so the session that landed shows, and keeps the title", async () => {
    let listReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/meeting-session" && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url === "/api/coach/meeting-session") {
        listReads++;
        const meetings = listReads > 1 ? [{ id: "m1", title: "Weekly sync", kind: "meeting", startedAt: "2026-12-20T15:00:00Z", endedAt: null }] : [];
        return new Response(JSON.stringify({ meetings }));
      }
      return new Response("{}");
    }));
    render(<MeetingCoachingPanel />);
    await waitFor(() => expect(listReads).toBe(1));
    fireEvent.change(screen.getByPlaceholderText("Weekly product sync"), { target: { value: "Weekly sync" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Start coaching" }));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    await waitFor(() => expect(listReads).toBe(2));
    expect(await screen.findByRole("link", { name: /Weekly sync/ })).toBeTruthy();
    expect((screen.getByPlaceholderText("Weekly product sync") as HTMLInputElement).value).toBe("Weekly sync");
  });
});
