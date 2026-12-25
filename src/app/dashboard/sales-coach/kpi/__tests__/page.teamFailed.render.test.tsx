// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * KPI page — the team roster's first load (2026-12-15). A 5xx (only reachable past the route's manager check) is said;
 * a 403 (a rep) still shows no team section and no message.
 */
import KpiAnalyticsPage from "../page";

let teamStatus = 500;
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
      if (url.startsWith("/api/coach/kpi/me")) return json({ sessionCount: 0, minSessions: 5, metrics: {}, sessions: {}, periodDays: null, scope: "self", team: null, canPool: false });
      if (url.startsWith("/api/coach/kpi/team")) return json({ error: "x" }, teamStatus);
      return json({}, 500);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("KPI page — team roster load", () => {
  it("a 500 for a manager says the team's numbers couldn't load", async () => {
    teamStatus = 500;
    render(<KpiAnalyticsPage />);
    expect(await screen.findByText(/Couldn.t load your team.s numbers/)).toBeTruthy();
  });
  it("a 403 (a rep) shows nothing about a team", async () => {
    teamStatus = 403;
    render(<KpiAnalyticsPage />);
    await screen.findByText(/compared to your own past/);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Couldn.t load your team/)).toBeNull();
  });
});
