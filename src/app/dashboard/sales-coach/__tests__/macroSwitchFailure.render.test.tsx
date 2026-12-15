// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, waitFor, cleanup, within, fireEvent } from "@testing-library/react";

/**
 * Audit 2026-12-15: a failed Macro Mode switch flipped back with no word, so a rep saw a switch that would not move.
 * It now says it could not change, where the rep tapped.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, loaded: true }),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));

import SalesCoachHome from "../page";

function stubFetch(macroEnabled: boolean) {
  // jsdom ships no matchMedia; a nested PWA banner probes it on mount.
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/macro-mode") && init?.method === "POST") return { ok: false, status: 500, json: async () => ({}) };
      if (url.includes("/macro-mode")) return { ok: true, json: async () => ({ enabled: macroEnabled }) };
      // Macro home is now the swipeable pager; page 0 (DoorScreen) fetches the day target.
      if (url.includes("day-target"))
        return {
          ok: true,
          json: async () => ({
            localDate: "2026-09-10",
            repName: "Rep",
            target: { doorsTarget: 80, presentationsTarget: 18, soldTarget: 2, usedStarter: true, salesGoal: 2, closeRatio: null, contactRatio: null, saleValueCents: null },
            today: { doors: 3, presentations: 2, sold: 1 },
          }),
        };
      if (url.includes("/door-log")) return { ok: true, json: async () => ({ doorsKnocked: 3, presentations: 2, sold: 1 }) };
      if (url.includes("/dashboard"))
        return {
          ok: true,
          json: async () => ({
            stats: {
              sessionsTotal: 66,
              sessionsThisWeek: 0,
              activeCount: 0,
              awaitingReview: 0,
              reviewedCount: 0,
              cuesTotal: 0,
              reviewsGenerated: 0,
              recentGrowth: [],
            },
          }),
        };
      if (url.includes("/identity")) return { ok: true, json: async () => ({ fullName: "Rep" }) };
      return { ok: true, json: async () => ({}) };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Sales Coach home — a failed Macro Mode switch", () => {
  it("leaving Macro Mode fails: the rep is told, and Macro Mode stays on", async () => {
    stubFetch(true);
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.getAllByText(/Couldn't turn Macro Mode off/).length).toBeGreaterThan(0));
    expect(m.getByRole("button", { name: /Exit Macro Mode/ })).toBeTruthy();
  });
});
