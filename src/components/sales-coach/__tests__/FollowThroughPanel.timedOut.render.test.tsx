// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { FollowThroughPanel, FOLLOW_THROUGH_STOPPED } from "../FollowThroughPanel";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { SESSION_RUN_HOLDER_MAX_S } from "@/lib/coach/v5/sessionRunWindow";

/**
 * Review round 48. A 504 means the platform stopped the read at its maxDuration, before it let go of its run claim. That
 * claim is cleared as stale only after the post-call run's window plus the claim margin, so Read this call stays held over
 * that window with the line that says the run stopped, and is freed only once the server has let go of it.
 */
const unread = { available: true, remote: true, read: null };
let posts = 0;
beforeEach(() => {
  posts = 0;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts += 1;
      return new Response("<html>Gateway timeout</html>", { status: 504 });
    }
    return new Response(JSON.stringify(unread), { status: 200 });
  }));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const button = () => screen.getByRole("button", { name: /Read this call/ }) as HTMLButtonElement;
let pressedAt = 0;
const advanceTo = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now()));
  });
};

describe("FollowThroughPanel: a read the platform stopped (504)", () => {
  it("Read this call stays held with the stopped line past the minute plus the margin, and is freed only after the post-call run's claim window", async () => {
    render(<FollowThroughPanel sessionId="s1" />);
    const b = await screen.findByRole("button", { name: /Read this call/ });
    pressedAt = Date.now();
    fireEvent.click(b);
    expect((await screen.findByText(FOLLOW_THROUGH_STOPPED, { exact: false })).closest('[role="status"]')).toBeTruthy();
    // A reload inside the hold (review round 49): still held, saying when it comes back, and a press sends nothing.
    expect(document.body.textContent).toContain(`${FOLLOW_THROUGH_STOPPED} It comes back by`);
    cleanup();
    render(<FollowThroughPanel sessionId="s1" />);
    expect((await screen.findByText(FOLLOW_THROUGH_STOPPED, { exact: false })).closest('[role="status"]')).toBeTruthy();
    expect(button().disabled).toBe(true);
    button().disabled = false;
    fireEvent.click(button());
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(posts).toBe(1);
    button().disabled = true;
    await advanceTo(60_000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(FOLLOW_THROUGH_STOPPED, { exact: false }).closest('[role="status"]')).toBeTruthy();
    expect(button().disabled).toBe(true);
    // The route's own claim window is not enough: the claim is cleared by the post-call run's window.
    await advanceTo(claimStaleMs(60) + LOST_MARGIN_MS + 5_000);
    expect(button().disabled).toBe(true);
    await advanceTo(claimStaleMs(SESSION_RUN_HOLDER_MAX_S) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.getByRole("alert").textContent).toBe("That read has had time to finish and the follow-through still shows none, so you can read this call again.");
    expect(screen.queryByText(FOLLOW_THROUGH_STOPPED, { exact: false })).toBeNull();
    expect(posts).toBe(1);
  });
});
