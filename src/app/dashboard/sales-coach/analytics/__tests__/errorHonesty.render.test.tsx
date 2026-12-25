// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * Honesty guard for Analytics fetch failures (audit 2026-08-18, founder-directed sweep). The team half already
 * distinguished a failed fetch from an empty team (teamDegraded); two other paths did not and are locked here:
 *   - PERSONAL stats: a failed /dashboard fetch left stats=null → Sessions 0 · Reviews 0 · Cues 0, telling a rep
 *     their work vanished (error-as-no-data / INV22). Now shows an honest "couldn't load your analytics".
 *   - Standard-mode SKILLS: the fetch swallowed errors, leaving skills=null → SkillScores spun "Reading your
 *     recent calls…" FOREVER on any failure. Now shows an honest "couldn't read your recent calls".
 */

const h = vi.hoisted(() => ({ standard: false }));

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({
  LearningHint: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/sales-coach/AgentEloBadge", () => ({ AgentEloBadge: () => null }));
// Render the fallback (SkillScores) directly so the Standard skills path is exercisable.
vi.mock("@/components/sales-coach/StandardAnalyticsManagerView", () => ({
  StandardAnalyticsManagerView: ({ fallback }: { fallback: React.ReactNode }) => fallback,
}));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: h.standard, loaded: true }),
}));

import AnalyticsPage from "../page";

function stubFetch(opts: { dashboardOk?: boolean; skillsOk?: boolean; series?: unknown } = {}) {
  const { dashboardOk = true, skillsOk = true, series = [] } = opts;
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/skills")) {
        return skillsOk
          ? { ok: true, status: 200, json: async () => ({ skills: [], sampleSessions: 0 }) }
          : { ok: false, status: 500, json: async () => ({}) };
      }
      if (url.includes("/dashboard")) {
        return dashboardOk
          ? { ok: true, status: 200, json: async () => ({ stats: { sessionsTotal: 42, reviewsGenerated: 5, cuesTotal: 100, recentGrowth: [] }, series }) }
          : { ok: false, status: 500, json: async () => ({}) };
      }
      if (url.includes("/team-analytics")) return { ok: true, status: 200, json: async () => ({ degraded: false, team: null, series: [] }) };
      return { ok: true, status: 200, json: async () => ({}) };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  h.standard = false;
});

describe("Analytics — fetch errors never render as no-data (founder 2026-08-18)", () => {
  it("own-stats fetch fails: honest 'couldn't load', NOT Sessions 0 / Reviews 0", async () => {
    stubFetch({ dashboardOk: false });
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load your analytics/i)).toBeTruthy());
    expect(screen.queryByText("Sessions")).toBeNull();
    expect(screen.queryByText("Reviews")).toBeNull();
  });

  it("own-stats fetch succeeds: the real numbers render, no error banner", async () => {
    stubFetch({ dashboardOk: true });
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText("Sessions")).toBeTruthy());
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load your analytics/i)).toBeNull();
  });

  it("Standard skills fetch fails: honest 'couldn't read', NOT an infinite 'Reading your recent calls…'", async () => {
    h.standard = true;
    stubFetch({ skillsOk: false });
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't read your recent calls/i)).toBeTruthy());
    expect(screen.queryByText(/Reading your recent calls/i)).toBeNull();
  });
});

describe("Analytics — a failed cue-reliance read (review 2026-12-14)", () => {
  it("series null says it couldn't load, never 'No completed sessions yet'", async () => {
    stubFetch({ series: null });
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn.t load your cue reliance/)).toBeTruthy());
    expect(screen.queryByText(/No completed sessions yet/)).toBeNull();
  });
  it("an empty series still reads as no sessions yet", async () => {
    stubFetch({ series: [] });
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/No completed sessions yet/)).toBeTruthy());
    expect(screen.queryByText(/Couldn.t load your cue reliance/)).toBeNull();
  });
});

describe("Analytics — every failed read offers Try again (2026-12-24)", () => {
  it("own stats: Try again reads them again and shows the numbers", async () => {
    let reads = 0;
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/dashboard")) return ++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ stats: { sessionsTotal: 42, reviewsGenerated: 5, cuesTotal: 100, recentGrowth: [] }, series: [] }));
      if (url.includes("/team-analytics")) return new Response(JSON.stringify({ error: "Team analytics is for managers only." }), { status: 403 });
      return new Response("{}");
    }));
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load your analytics/i)).toBeTruthy());
    expect(screen.queryByText(/Try again shortly/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.getByText("42")).toBeTruthy());
    expect(screen.queryByText(/Couldn't load team analytics/)).toBeNull();
  });

  it("own stats whose answer is cut off say they could not load, instead of a blank page", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input).includes("/dashboard") ? new Response("{\"stats\": {", { status: 200 }) : new Response("{}", { status: 403 }))));
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load your analytics/i)).toBeTruthy());
  });

  it("a team read that fails on the server is said, with Try again; a rep's 403 stays silent", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/dashboard")) return new Response(JSON.stringify({ stats: { sessionsTotal: 1, reviewsGenerated: 0, cuesTotal: 0, recentGrowth: [] }, series: [] }));
      if (url.includes("/team-analytics")) return new Response("<html>502</html>", { status: 502 });
      return new Response("{}");
    }));
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load team analytics/)).toBeTruthy());
  });

  it("Standard skills: Try again reads them again", async () => {
    h.standard = true;
    let reads = 0;
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/skills")) return ++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ skills: [], sampleSessions: 0 }));
      if (url.includes("/dashboard")) return new Response(JSON.stringify({ stats: { sessionsTotal: 1, reviewsGenerated: 0, cuesTotal: 0, recentGrowth: [] }, series: [] }));
      return new Response("{}", { status: 403 });
    }));
    render(<AnalyticsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't read your recent calls/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(reads).toBe(2));
    await waitFor(() => expect(screen.queryByText(/Couldn't read your recent calls/i)).toBeNull());
  });
});
