// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review 2026-12-21: a failed first stats read left the call page with no recording, no stats and no reason; a manager
 * read the rep's 30-day averages labelled "your avg"; an outside link with cuts now arrives withheld, and says so.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("@/lib/hooks/useCallMediaSession", () => ({ useCallMediaSession: () => {} }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { RemoteCallPanel } from "../RemoteCallPanel";

const WIRE = {
  remote: true, measurable: true, estimated: false, untimed: 0,
  stats: { talkRatioTime: 0.5, longestRepMonologueMs: 30_000, longestCustomerStoryMs: 20_000, interactivity: 5, patienceMs: 800, repQuestionsPerHour: 20 },
  lanes: { rep: [[0, 10_000]], customer: [[10_000, 20_000]], unknown: [] },
  averages: { talkRatioTime: 0.4, longestRepMonologueMs: 20_000, longestCustomerStoryMs: 10_000, interactivity: 4, patienceMs: 700, repQuestionsPerHour: 18, sessions: 3 },
  audioUrl: null, audioPreparing: false, audioUnchecked: false,
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function serve(stats: () => { ok: boolean; body?: unknown }) {
  const f = vi.fn((url: string) => {
    if (url.endsWith("/stats")) {
      const r = stats();
      return Promise.resolve({ ok: r.ok, status: r.ok ? 200 : 500, json: () => Promise.resolve(r.body ?? {}) });
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ trims: [] }) });
  });
  vi.stubGlobal("fetch", f);
  return f;
}

describe("RemoteCallPanel stats states", () => {
  it("a failed first read says so, and Try again reads it again", async () => {
    const answers = [{ ok: false }, { ok: true, body: { ...WIRE, ownCall: true } }];
    serve(() => answers.shift() ?? { ok: true, body: WIRE });
    render(<RemoteCallPanel sessionId="s1" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load this call's recording and stats");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getAllByText(/your avg/).length).toBeGreaterThan(0);
  });
  it("a manager reading a rep's call sees the rep's averages named as the rep's", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, ownCall: false } }));
    render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(screen.getAllByText(/rep's avg/).length).toBeGreaterThan(0));
    expect(screen.queryByText(/your avg/)).toBeNull();
    expect(screen.getByText(/the rep's averages are their own last 30 days/)).toBeTruthy();
  });
  it("an outside recording with cuts says why it doesn't play", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, audioWithheld: true } }));
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    expect((await screen.findByText(/stored outside EloState/)).getAttribute("role")).toBe("status");
    expect(container.querySelector("audio")).toBeNull();
  });
});
