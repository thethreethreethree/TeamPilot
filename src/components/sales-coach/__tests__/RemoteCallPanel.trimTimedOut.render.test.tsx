// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

/**
 * Review round 48. A 504 on a trim means the platform stopped it at its maxDuration, before the route let go of its run
 * claim, so a press before the claim goes stale is refused as busy. Trim it stays held over that window with the line
 * that says the run stopped, and is freed only once the server has let go of it. A restore takes no claim, so its 504
 * still means the function ended.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel, TRIM_STOPPED } from "../RemoteCallPanel";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

const MAX_S = 300;
const WIRE = {
  remote: true, measurable: true, estimated: false, untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] }, averages: null,
  audioUrl: "https://example.test/a.mp3", audioPreparing: false, audioUnchecked: false,
};
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const TRIMMED = { id: "11111111-1111-4111-8111-111111111111", startMs: 20_000, endMs: 25_000, at: "2026-12-24T10:00:10Z" };
const st = { posts: 0, trims: [] as unknown[] };
beforeEach(() => {
  Object.assign(st, { posts: 0, trims: [] });
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (url.endsWith("/stats")) return json(WIRE);
    if (url.includes("/trim") && !url.includes("/trimmed-audio") && method === "POST") {
      st.posts += 1;
      return Promise.resolve(new Response("<html>Gateway timeout</html>", { status: 504 }));
    }
    if (url.includes("/trim") && !url.includes("/trimmed-audio")) return json({ trims: st.trims });
    return json({});
  }));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const control = (text: string, root: HTMLElement = document.body) => {
  const el = within(root).getAllByText(text).map((n) => n.closest("button")).find(Boolean);
  if (!el) throw new Error(`No button reads "${text}"`);
  return el as HTMLButtonElement;
};
let pressedAt = 0;
const advanceTo = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now()));
  });
};

describe("RemoteCallPanel: a trim the platform stopped (504)", () => {
  it("Trim it stays held with the stopped line past the route's time plus the margin, and is freed only after the claim's window", async () => {
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    const audio = container.querySelector("audio")!;
    fireEvent.click(await screen.findByText(/Start a clip at 0:00/));
    Object.defineProperty(audio, "currentTime", { value: 5, configurable: true, writable: true });
    fireEvent.timeUpdate(audio);
    fireEvent.click(await screen.findByText(/End clip at 0:05/));
    fireEvent.click(screen.getByText(/Trim this section/));
    pressedAt = Date.now();
    fireEvent.click(control("Trim it"));
    expect((await screen.findByText(TRIM_STOPPED, { exact: false })).closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    await advanceTo(MAX_S * 1000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(TRIM_STOPPED, { exact: false }).closest('[role="status"]')).toBeTruthy();
    expect(control("Trim it").disabled).toBe(true);
    await advanceTo(claimStaleMs(MAX_S) + LOST_MARGIN_MS - 1_000);
    expect(control("Trim it").disabled).toBe(true);
    await advanceTo(claimStaleMs(MAX_S) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(control("Trim it again anyway").disabled).toBe(false));
    expect(screen.queryByText(TRIM_STOPPED, { exact: false })).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a restore takes no claim: its 504 with the trim still there is read at once as not restored, and Restore again anyway is offered", async () => {
    st.trims = [TRIMMED];
    render(<RemoteCallPanel sessionId="s1" />);
    const restore = await waitFor(() => control("Restore"));
    fireEvent.click(restore);
    await waitFor(() => expect(control("Restore again anyway").disabled).toBe(false));
    expect(screen.queryByText(TRIM_STOPPED)).toBeNull();
    expect(st.posts).toBe(1);
  });

  it("a stopped trim is still held after a reload, says when it comes back, and holds Restore too (review round 49)", async () => {
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    const audio = container.querySelector("audio")!;
    fireEvent.click(await screen.findByText(/Start a clip at 0:00/));
    Object.defineProperty(audio, "currentTime", { value: 5, configurable: true, writable: true });
    fireEvent.timeUpdate(audio);
    fireEvent.click(await screen.findByText(/End clip at 0:05/));
    fireEvent.click(screen.getByText(/Trim this section/));
    pressedAt = Date.now();
    fireEvent.click(control("Trim it"));
    await screen.findByText(TRIM_STOPPED, { exact: false });
    cleanup();
    st.trims = [TRIMMED];
    render(<RemoteCallPanel sessionId="s1" />);
    const line = (await screen.findByText(TRIM_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line.textContent).toContain("It comes back");
    await waitFor(() => expect(control("Restore").disabled).toBe(true));
    expect(st.posts).toBe(1);
    cleanup();
    st.trims = [];
    render(<RemoteCallPanel sessionId="s2" />);
    await waitFor(() => expect(container.querySelector("audio")).toBeNull());
    expect(screen.queryByText(TRIM_STOPPED, { exact: false })).toBeNull();
  });
});
