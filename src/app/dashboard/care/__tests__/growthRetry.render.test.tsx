// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";

/** 2026-12-24 sweep: a failed learning snapshot said to try again shortly; it now has Try again, which reads now. */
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("C.A.R.E home learning snapshot", () => {
  it("Try again reads the snapshot now and the line goes", async () => {
    let down = true;
    let growthReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.startsWith("/api/me/identity")) return ok({ role: "agent" });
      if (url.startsWith("/api/care/leadership/team")) return new Response("{}", { status: 403 });
      if (url.startsWith("/api/care/agent/growth")) { growthReads += 1; return down ? new Response("{}", { status: 500 }) : ok({ snapshot: null }); }
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [] });
      if (url.startsWith("/api/care/agent/patterns")) return ok({ patterns: [] });
      return ok({});
    }));
    render(<CareHomePage />);
    const line = (await screen.findByText(/Couldn.t load your learning snapshot/)).closest('[role="alert"]') as HTMLElement;
    expect(line.textContent).not.toMatch(/shortly/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load your learning snapshot/)).toBeNull());
    expect(growthReads).toBe(2);
  });

  it("Try again while a poll is on its way goes back to Try again, without saying it failed (cross-exam round 9)", async () => {
    // The 20-second poll is captured so the test can start it; every other interval runs as usual.
    let poll: (() => void) | null = null;
    const realSetInterval = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 20_000) { poll = fn; return 0 as never; }
      return realSetInterval(fn, ms, ...rest);
    }) as never);
    let growthReads = 0;
    let release: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.startsWith("/api/me/identity")) return ok({ role: "agent" });
      if (url.startsWith("/api/care/leadership/team")) return new Response("{}", { status: 403 });
      if (url.startsWith("/api/care/agent/growth")) {
        growthReads += 1;
        if (growthReads === 1) return new Response("{}", { status: 500 });
        return new Promise<Response>((res) => { release = res; });
      }
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [] });
      if (url.startsWith("/api/care/agent/patterns")) return ok({ patterns: [] });
      return ok({});
    }));
    render(<CareHomePage />);
    const line = (await screen.findByText(/Couldn.t load your learning snapshot/)).closest('[role="alert"]') as HTMLElement;
    await act(async () => { poll!(); });
    await vi.waitFor(() => expect(growthReads).toBe(2));
    await act(async () => { fireEvent.click(within(line).getByRole("button", { name: "Try again" })); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText(/It still did not load/)).toBeNull();
    expect(within(line).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(growthReads).toBe(2);
    await act(async () => { release(ok({ snapshot: null })); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText(/Couldn.t load your learning snapshot/)).toBeNull();
  });
});
