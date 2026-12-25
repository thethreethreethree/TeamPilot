// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Review 2026-12-21. (1) The review link is offered only once the recording has saved: a review opened while it
 * was still uploading was built without the end of the meeting and kept. (2) A prep is used for one meeting:
 * "Start another" drops it, and a prep that didn't attach is said, not shown as loaded.
 */
const hook = vi.hoisted(() => ({ status: "idle" as string, recordingSaved: null as boolean | null }));
vi.mock("@/lib/coach/v5/useMeetingCoaching", () => ({
  useMeetingCoaching: () => ({
    status: hook.status, recordingSaved: hook.recordingSaved, error: null, micLevel: 0, partial: "", turns: [], currentCue: null,
    cueStatus: "idle", autoCoach: false, setAutoCoach: () => {}, requestCue: () => {}, markNearingEnd: () => {},
    start: async () => {}, stop: () => {},
  }),
}));
vi.mock("@/components/sales-coach/MeetingTrendTile", () => ({ MeetingTrendTile: () => null }));
vi.mock("@/components/sales-coach/MeetingHistoryList", () => ({ MeetingHistoryList: () => null }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { MeetingCoachingPanel } from "../MeetingCoachingPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  hook.status = "idle";
  hook.recordingSaved = null;
  window.history.replaceState(null, "", "/");
});

function stubFetch(posts: unknown[], prepLinked = true) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (url === "/api/coach/meeting-session" && init?.method === "POST") {
      posts.push(JSON.parse(init.body!));
      return { ok: true, status: 200, json: async () => ({ session: { id: `s${posts.length}` }, prepLinked }), text: async () => JSON.stringify({ session: { id: `s${posts.length}` }, prepLinked }) };
    }
    return { ok: true, json: async () => ({}) };
  }));
}
async function startMeeting() {
  fireEvent.change(screen.getByPlaceholderText("Weekly product sync"), { target: { value: "Sync" } });
  const box = screen.getByRole("checkbox") as HTMLInputElement;
  if (!box.checked) fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "Start coaching" }));
  await screen.findByRole("button", { name: "Stop" });
}

describe("MeetingCoachingPanel — review link and prep", () => {
  it("offers the review only after the recording saved, and 'Start another' starts without the prep", async () => {
    window.history.replaceState(null, "", "/dashboard/meeting-coach?prepId=prep-1");
    const posts: Array<{ prepId?: string }> = [];
    stubFetch(posts);
    const { rerender } = render(<MeetingCoachingPanel initialPrepId="prep-1" />);
    expect(screen.getByText(/Your prep is loaded/)).toBeTruthy();
    await startMeeting();
    expect(posts[0]?.prepId).toBe("prep-1");
    hook.status = "live";
    rerender(<MeetingCoachingPanel initialPrepId="prep-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Review this meeting (saving…)")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Review this meeting" })).toBeNull();
    hook.recordingSaved = true;
    rerender(<MeetingCoachingPanel initialPrepId="prep-1" />);
    expect(screen.getByRole("link", { name: "Review this meeting" }).getAttribute("href")).toBe("/dashboard/meeting-coach/s1/review");
    fireEvent.click(screen.getByRole("button", { name: "Start another" }));
    expect(screen.queryByText(/Your prep is loaded/)).toBeNull();
    expect(window.location.search).toBe("");
    hook.status = "idle";
    await act(async () => {});
    await startMeeting();
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]?.prepId).toBeUndefined();
  });

  it("a prep that didn't attach is said, not shown as loaded", async () => {
    const posts: unknown[] = [];
    stubFetch(posts, false);
    render(<MeetingCoachingPanel initialPrepId="prep-1" />);
    await startMeeting();
    expect(screen.getByRole("status").textContent).toMatch(/didn.t attach/);
  });
});
