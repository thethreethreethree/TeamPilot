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
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
function serve(stats: () => { ok: boolean; body?: unknown; status?: number }) {
  const f = vi.fn((url: string) => {
    if (url.endsWith("/stats")) {
      const r = stats();
      return Promise.resolve({ ok: r.ok, status: r.ok ? 200 : (r.status ?? 500), json: () => Promise.resolve(r.body ?? {}) });
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ trims: [] }) });
  });
  vi.stubGlobal("fetch", f);
  return f;
}

describe("RemoteCallPanel stats states", () => {
  it("cut sections not checked: Try again asks again in place, and a check that runs brings the player (2026-12-24 sweep)", async () => {
    const answers = [{ ok: true, body: { ...WIRE, audioUnchecked: true } }, { ok: true, body: { ...WIRE, audioUrl: "https://x/a.mp3" } }];
    const f = serve(() => answers.shift() ?? { ok: true, body: { ...WIRE, audioUrl: "https://x/a.mp3" } });
    render(<RemoteCallPanel sessionId="s1" />);
    const line = await screen.findByText(/Couldn.t check this recording for cut sections/);
    expect(line.textContent).not.toMatch(/Refresh/);
    const before = f.mock.calls.filter((c) => String(c[0]).endsWith("/stats")).length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn.t check this recording for cut sections/)).toBeNull());
    expect(f.mock.calls.filter((c) => String(c[0]).endsWith("/stats")).length).toBe(before + 1);
  });
  it("cut sections still not checked: the line says the second try failed too", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, audioUnchecked: true } }));
    render(<RemoteCallPanel sessionId="s1" />);
    await screen.findByText(/Couldn.t check this recording for cut sections/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
  });
  it("cut sections not checked and the second read fails: the line stays and says so", async () => {
    const answers = [{ ok: true, body: { ...WIRE, audioUnchecked: true } }, { ok: false }];
    serve(() => answers.shift() ?? { ok: false });
    render(<RemoteCallPanel sessionId="s1" />);
    await screen.findByText(/Couldn.t check this recording for cut sections/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
  });
  it("a failed first read says so, and Try again reads it again", async () => {
    const answers = [{ ok: false }, { ok: true, body: { ...WIRE, ownCall: true } }];
    serve(() => answers.shift() ?? { ok: true, body: WIRE });
    render(<RemoteCallPanel sessionId="s1" />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load this call's recording and stats");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getAllByText(/your avg/).length).toBeGreaterThan(0);
  });
  it("signed out says the one sentence, signs in in a new tab, and keeps Try again; refused says what can help", async () => {
    let status = 401;
    serve(() => (status === 401 ? { ok: false, status: 401 } : { ok: true, body: WIRE }));
    render(<RemoteCallPanel sessionId="s1" simple />);
    expect((await screen.findByRole("alert")).textContent).toContain("Your sign-in has ended. Sign in again.");
    // A new tab (founder 2026-12-24), so this page and what is typed on it stay; it comes back to this page.
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe(`/sales-coach/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    expect(link.getAttribute("target")).toBe("_blank");
    // Signed in there: Try again here loads the call.
    status = 200;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    cleanup();
    serve(() => ({ ok: false, status: 404 }));
    render(<RemoteCallPanel sessionId="s1" simple />);
    expect((await screen.findByRole("alert")).textContent).toContain("aren't available to you");
  });
  it("a manager reading a rep's call sees the rep's averages named as the rep's", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, ownCall: false } }));
    render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(screen.getAllByText(/rep's avg/).length).toBeGreaterThan(0));
    expect(screen.queryByText(/your avg/)).toBeNull();
    expect(screen.getByText(/the rep's averages are their own last 30 days/)).toBeTruthy();
    // Supervisor 2026-12-21: the rep's lane, its play button and each bar's spoken name say "Rep", never "You".
    expect(screen.getAllByText("Rep").length).toBeGreaterThan(0);
    expect(screen.queryByText("You")).toBeNull();
    expect(document.querySelector('[aria-label^="You "]')).toBeNull();
    expect(document.querySelector('[aria-label^="Rep "]')).not.toBeNull();
  });
  it("the rep reading their own call still sees their lane as You", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, ownCall: true } }));
    render(<RemoteCallPanel sessionId="s1" />);
    await waitFor(() => expect(screen.getAllByText("You").length).toBeGreaterThan(0));
  });
  it("an outside recording with cuts says why it doesn't play", async () => {
    serve(() => ({ ok: true, body: { ...WIRE, audioWithheld: true } }));
    const { container } = render(<RemoteCallPanel sessionId="s1" simple />);
    expect((await screen.findByText(/stored outside EloState/)).getAttribute("role")).toBe("status");
    expect(container.querySelector("audio")).toBeNull();
  });
});
