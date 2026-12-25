// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * RepArena — the rep's gamification dashboard has three states (loading / empty / populated). This locks all three,
 * including the loading branch that used to render UNSTYLED (it now carries <ArenaStyles/> like its siblings). Fetch
 * is stubbed per-URL (the component reads /my-points + /leaderboard); static content is asserted (band label, stat
 * labels, odometer, best-pitch link) rather than the RAF-animated gauge number.
 */

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import { RepArena } from "../RepArena";

function stubFetch(myPoints: unknown, leaderboard: unknown, opts: { hang?: boolean } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      if (opts.hang) return new Promise(() => {}); // never resolves → component stays in loading
      const body = String(url).includes("leaderboard") ? leaderboard : myPoints;
      return Promise.resolve({ ok: true, json: async () => body });
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RepArena — states", () => {
  it("shows the loading state (with styles) until data resolves", () => {
    stubFetch(null, null, { hang: true });
    const { container } = render(<RepArena />);
    expect(screen.getByText(/Loading your arena/i)).toBeTruthy();
    // the loading branch must carry the style block (the bug this locks) — a <style> is present.
    expect(container.querySelector("style")).toBeTruthy();
  });

  it("shows the empty state for a rep with no scored sessions", async () => {
    stubFetch({ rows: [], total: 0, avg: 0, sessions: 0 }, { rows: [], meId: "me", meRank: null });
    render(<RepArena />);
    await waitFor(() => expect(screen.getByText(/No coached pitches yet/i)).toBeTruthy());
  });

  /**
   * A REP — not a manager — WITH scored pitches.
   *
   * `/api/coach/gamification/leaderboard` answers a non-manager with
   * `{ period, managerView: false, meId }` at status 200 and NO `rows` (leaderboard/route.ts:58).
   * The ranking is withheld server-side on purpose.
   *
   * Every existing test in this file stubs a full leaderboard, so the shape a REP actually
   * receives was never rendered. `if (l) setLb(l as Lb)` cast it to a type claiming `rows` always
   * exists, and `lb?.rows.find(...)` — `?.` on `lb`, nothing on `rows` — threw during render.
   *
   * The empty-state guard is `mp.sessions === 0`, so this was unreachable only while nothing
   * scored pitches. The scoring pipeline shipped the same day is what would have made it live:
   * the first backfill turns "the dashboards are empty" into "the rep's screen is broken".
   */
  it("renders for a REP, whose leaderboard response carries no rows at all", async () => {
    stubFetch(
      { rows: [{ session_id: "s1", points: 70, band: "solid", created_at: "2026-09-01T00:00:00Z" }], total: 70, avg: 70, sessions: 1 },
      // The route's real non-manager body. Not a trimmed-down convenience fixture.
      { period: "all", managerView: false, meId: "me" }
    );
    render(<RepArena />);
    // A POSITIVE assertion, deliberately. `queryByText(...).toBeNull()` passes on an EMPTY
    // container too, so it would go green against the very crash this test exists for — React
    // swallows the render error and leaves nothing behind. Asserting content that only exists when
    // the render COMPLETED is what makes reverting the fix fail here.
    await waitFor(() => expect(screen.getByText("Total points earned")).toBeTruthy());
    expect(screen.getByText("Strong sessions")).toBeTruthy();
  });

  it("renders the populated arena: band from avg, totals, stats, and a best-pitch link", async () => {
    const myPoints = {
      // s1 = Elite (92), s2 = Developing (45) so neither record band equals the gauge's band (avg 76 → Solid),
      // keeping each getByText unambiguous.
      rows: [
        { session_id: "s1", points: 92, band: "elite", created_at: "2026-09-01T00:00:00Z" },
        { session_id: "s2", points: 45, band: "developing", created_at: "2026-08-20T00:00:00Z" },
      ],
      total: 137,
      avg: 76,
      sessions: 2,
    };
    const leaderboard = { rows: [{ agent_id: "me", best_points: 92, deals: 3 }], meId: "me", meRank: 1 };
    stubFetch(myPoints, leaderboard);
    render(<RepArena />);

    await waitFor(() => expect(screen.getByText("Total points earned")).toBeTruthy());
    expect(screen.getByText("Solid")).toBeTruthy(); // gauge label = band for avg 76
    expect(screen.getByText(/Best 92/)).toBeTruthy(); // sub: best + rank
    expect(screen.getByText("Strong sessions")).toBeTruthy();
    expect(screen.getByText("Deals closed")).toBeTruthy();
    // the top best-pitch (92 → Elite) links to its own after-pitch
    const link = screen.getByRole("link", { name: /Elite/i }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/dashboard/sales-coach/s1/after-pitch");
  });
});

describe("RepArena — Deals closed", () => {
  const mp = { rows: [{ session_id: "s1", points: 70, band: "solid", created_at: "2026-09-01T00:00:00Z" }], total: 70, avg: 70, sessions: 1 };
  const dealsValue = () => screen.getByText("Deals closed").previousElementSibling?.textContent;

  it("a rep (no leaderboard rows) sees their own count from my-points, not 0", async () => {
    stubFetch({ ...mp, deals: 4 }, { period: "all", managerView: false, meId: "me" });
    render(<RepArena />);
    await waitFor(() => expect(screen.getByText("Deals closed")).toBeTruthy());
    expect(dealsValue()).toBe("4");
  });

  it("no count from either source: a dash, not 0", async () => {
    stubFetch(mp, { period: "all", managerView: false, meId: "me" });
    render(<RepArena />);
    await waitFor(() => expect(screen.getByText("Deals closed")).toBeTruthy());
    expect(dealsValue()).toBe("—");
  });

  it("a failed points read offers Try again, which reads again (2026-12-24 sweep)", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", f);
    render(<RepArena />);
    await screen.findByText(/Couldn.t load your points/);
    const before = f.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(f.mock.calls.length).toBeGreaterThan(before));
  });
});
