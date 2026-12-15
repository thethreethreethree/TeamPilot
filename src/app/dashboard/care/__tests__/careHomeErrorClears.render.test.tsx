// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Audit 2026-12-15: the C.A.R.E home polls every 20 seconds. One failed poll set "Couldn't reach the server." and no
 * later good poll cleared it, so the red banner stayed for the rest of the visit over numbers that were refreshing.
 * Pinned: a good poll clears it.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("@/components/care/mobile/MobileHomeRedirect", () => ({ MobileHomeRedirect: () => null }));
vi.mock("@/components/pwa/EnableNotificationsBanner", () => ({ EnableNotificationsBanner: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isExpert: false, loaded: true }) }));

import CareHomePage from "../page";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("C.A.R.E home — the 20-second poll", () => {
  it("a good poll clears an earlier could-not-reach banner", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (down && url.startsWith("/api/care/leadership/team")) throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/me/identity")) return ok({ role: "agent" });
      if (url.startsWith("/api/care/leadership/team")) return new Response("{}", { status: 403 });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [] });
      if (url.startsWith("/api/care/agent/patterns")) return ok({ patterns: [] });
      return ok({});
    }));
    render(<CareHomePage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't reach the server");
    down = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.queryByText(/Couldn.t reach the server/)).toBeNull();
  });
});
