// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { PATTERNS_FREED, PATTERNS_RUNNING, PATTERNS_STOPPED, PATTERNS_UNREAD } from "@/lib/coach/v5/whyPatternsHold";

/**
 * (sweep 2026-12-26) building a rep's why patterns is a paid AI run that is saved. When its answer was lost the card said
 * "Couldn't build your patterns." and the button built again, paying twice. Now the saved set is read back first, and
 * the button is held until it shows or the route's time is up.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/sales-coach/sessions",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => null }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isStandard: false, isExpert: true, loaded: true }) }));

import Page from "../page";

const PRESS = Date.parse("2026-12-26T12:00:00Z");
const SET = { hasEnoughData: true, whysAnalyzed: 6, patterns: [{ pattern: "You stop at the first price question.", frequency: "in 4 of 6", outcomeAssociation: "usually a no sale", kind: "growth" }], note: "", failed: false };
const NONE = { stored: null, storedAt: null, whysAvailable: 6, gateMet: true, stale: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
type Answer = () => Response | Promise<Response>;
const dropped: Answer = async () => {
  throw new TypeError("Failed to fetch");
};
function serve(opts: { posts: Answer[]; reads: Answer[] }) {
  const state = { posts: 0, reads: 0 };
  let loaded = false;
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    if (u.includes("/list")) return json({ sessions: [], isManager: false });
    if (u.includes("why-patterns") && init?.method === "POST") return opts.posts[Math.min(state.posts++, opts.posts.length - 1)]!();
    if (u.includes("why-patterns")) {
      if (!loaded) {
        loaded = true;
        return json(NONE);
      }
      return opts.reads[Math.min(state.reads++, opts.reads.length - 1)]!();
    }
    return json({});
  }));
  return state;
}
const buildButton = () => screen.getByRole("button", { name: /See what I.m learning|Build again anyway/ }) as HTMLButtonElement;

describe("why patterns whose build answer was lost", () => {
  it("are held behind a read-only Check again", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    const st = serve({ posts: [dropped], reads: [() => json(NONE)] });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /See what I.m learning/ }));
    expect((await screen.findByText(PATTERNS_RUNNING)).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(st.posts).toBe(1);
    expect(screen.queryByText("Couldn't build your patterns.")).toBeNull();
  });

  it("a set saved since the press is shown", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS);
    serve({ posts: [() => new Response("", { status: 502 })], reads: [() => json({ stored: SET, storedAt: "2026-12-26T12:00:30Z", whysAvailable: 6, gateMet: true, stale: false })] });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /See what I.m learning/ }));
    expect(await screen.findByText("You stop at the first price question.")).toBeTruthy();
    expect(screen.queryByText(PATTERNS_RUNNING)).toBeNull();
  });

  it("past the route's time with a clean read and none saved, Build again anyway sends once more", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [dropped, () => json({ patterns: SET })], reads: [() => json(NONE)] });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /See what I.m learning/ }));
    expect(await screen.findByText(PATTERNS_RUNNING)).toBeTruthy();
    now += 75_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(PATTERNS_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Build again anyway/ }));
    expect(await screen.findByText("You stop at the first price question.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });

  it("a read that fails holds the button behind Try again, which only reads; a second failure says it still did not load", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => PRESS + 100_000);
    const st = serve({ posts: [dropped], reads: [() => json({}, 500)] });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /See what I.m learning/ }));
    const line = (await screen.findByText(PATTERNS_UNREAD)).closest("[role=alert]") as HTMLElement;
    expect(buildButton().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    await waitFor(() => expect(st.reads).toBe(2));
    expect(st.posts).toBe(1);
  });
});

// Review round 48: a 504 says the platform stopped the run before it let go of its claim, so the button stays held,
// saying it stopped, until the claim has gone stale (maxDuration + 60 s + 15 s from the press), not just the route's time.
describe("why patterns that the platform stopped (504)", () => {
  it("says it stopped and stays held past the route's time, until the server has let go of the run", async () => {
    let now = PRESS;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const st = serve({ posts: [() => new Response("", { status: 504 }), () => json({ patterns: SET })], reads: [() => json(NONE)] });
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /See what I.m learning/ }));
    expect((await screen.findByText(PATTERNS_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    // A reload inside the hold (review round 49): still held, saying when it comes back, and judged from the real press.
    expect(document.body.textContent).toContain(`${PATTERNS_STOPPED} It comes back`);
    cleanup();
    render(<Page />);
    expect((await screen.findByText(PATTERNS_STOPPED, { exact: false })).closest("[role=status]")).toBeTruthy();
    expect(buildButton().disabled).toBe(true);
    now = PRESS + (60 + 15 + 5) * 1000;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(document.body.textContent).toContain(PATTERNS_STOPPED);
    expect(screen.queryByText(PATTERNS_FREED)).toBeNull();
    expect(buildButton().disabled).toBe(true);
    now = PRESS + (60 + 60 + 15) * 1000 + 1;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(PATTERNS_FREED)).closest("[role=status]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Build again anyway/ }));
    expect(await screen.findByText("You stop at the first price question.")).toBeTruthy();
    expect(st.posts).toBe(2);
  });
});
