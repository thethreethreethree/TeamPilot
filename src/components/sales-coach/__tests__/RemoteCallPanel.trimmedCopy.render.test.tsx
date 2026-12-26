// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review 2026-12-13: a call with trims plays only its silenced copy. Pinned: while the server says the copy is being
 * prepared there is no player; the page asks for the copy once, reads the stats again, and plays the link it gets; a
 * failed copy offers Try again; trims that couldn't be read say so and play nothing.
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

function serve(opts: { copyOk: boolean; slowMs?: number; neverReady?: boolean }) {
  let made = false;
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (init?.method === "POST" && url.endsWith("/trimmed-audio")) {
      posts.push(url);
      const answer = () => {
        if (opts.copyOk && !opts.neverReady) made = true;
        return { ok: opts.copyOk, json: () => Promise.resolve(opts.copyOk ? { ready: true } : { error: "x" }) };
      };
      // Review 2026-12-13: a real copy takes seconds; an answer that arrives after React re-renders must still land.
      return opts.slowMs ? new Promise((res) => setTimeout(() => res(answer()), opts.slowMs)) : Promise.resolve(answer());
    }
    const body = url.endsWith("/stats")
      ? { ...WIRE, audioUrl: made ? "https://example.test/trimmed.mp3" : null, audioPreparing: !made, audioUnchecked: false }
      : { trims: [{ id: "t1", startMs: 1000, endMs: 2000 }] };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  }));
  return posts;
}

describe("RemoteCallPanel — silenced copy", () => {
  it("asks for the copy once, then plays the link the stats give", async () => {
    const posts = serve({ copyOk: true });
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/trimmed.mp3"));
    expect(posts).toEqual(["/api/coach/remote/s1/trimmed-audio"]);
    expect(container.querySelector("audio")?.getAttribute("controlslist")).toBe("nodownload");
  });
  it("a slow copy still lands: the player appears when the answer comes back after re-renders (review 2026-12-13)", async () => {
    const posts = serve({ copyOk: true, slowMs: 60 });
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText(/Preparing the recording without its cut sections/)).toBeTruthy();
    await waitFor(() => expect(container.querySelector("audio")?.getAttribute("src")).toBe("https://example.test/trimmed.mp3"), { timeout: 2000 });
    expect(posts).toHaveLength(1);
  });
  it("a copy made but still reported as preparing stops after two asks and offers Try again", async () => {
    const posts = serve({ copyOk: true, neverReady: true, slowMs: 10 });
    render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByRole("button", { name: "Try again" }, { timeout: 2000 })).toBeTruthy();
    expect(posts).toHaveLength(2);
  });
  it("a failed copy plays nothing and offers Try again, which asks again", async () => {
    const posts = serve({ copyOk: false });
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posts.length).toBe(2));
    expect(container.querySelector("audio")).toBeNull();
  });
  it("trims that couldn't be read: nothing plays, and it says why", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(url.endsWith("/stats") ? { ...WIRE, audioUrl: null, audioPreparing: false, audioUnchecked: true } : { trims: [] }) })));
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    expect(await screen.findByText(/Couldn't check this recording for cut sections/)).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
  });

  it("a cut-sections check that fails offers Try again, which checks again; nothing plays meanwhile (2026-12-24 sweep)", async () => {
    let trimReads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.endsWith("/stats")) return Promise.resolve({ ok: true, json: () => Promise.resolve({ ...WIRE, audioUrl: "https://example.test/a.mp3", audioPreparing: false, audioUnchecked: false }) });
      if (url.includes("/trim")) {
        trimReads += 1;
        return Promise.resolve(trimReads === 1 ? { ok: false, status: 500, json: () => Promise.resolve({}) } : { ok: true, json: () => Promise.resolve({ trims: [] }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    }));
    const { container } = render(<RemoteCallPanel sessionId="s1" />);
    await screen.findByText(/Couldn.t check this recording for cut sections/);
    expect(container.querySelector("audio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(container.querySelector("audio")).not.toBeNull());
    expect(trimReads).toBe(2);
  });
});
