// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * The sessions list says when it could not be read, and offers Try again (2026-12-24). A body cut off on the way back
 * threw and left the page blank; the failed line said "Try again shortly" with nothing to press.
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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const FAILED = /Couldn.t load your sessions right now/;

function stub(list: () => Response) {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input).includes("/list") ? list() : new Response("{}"))));
}

describe("sessions list when a read fails", () => {
  it("an answer cut off on the way back says the list could not load", async () => {
    stub(() => new Response("{\"sessions\": [", { status: 200 }));
    render(<Page />);
    expect(await screen.findByText(FAILED)).toBeTruthy();
  });

  it("Try again reads the list again, and the line leaves once it reads", async () => {
    let reads = 0;
    stub(() => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ sessions: [], isManager: false }))));
    render(<Page />);
    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(screen.queryByText(/Try again shortly/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.queryByText(FAILED)).toBeNull());
    expect(reads).toBe(2);
  });

  it("a dashboard read cut off, refused or unanswered says the cue reliance could not load, and Try again reads it again", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() })));
    const answers = [
      () => new Response("{\"stats\": {", { status: 200 }),
      () => new Response("{}", { status: 500 }),
      () => Promise.reject(new TypeError("Failed to fetch")),
      () => new Response(JSON.stringify({ stats: null, series: [] })),
    ];
    let dash = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("/list")) return new Response(JSON.stringify({ sessions: [], isManager: false }));
      if (u.includes("/dashboard")) return answers[dash++]!();
      return new Response("{}");
    }));
    render(<Page />);
    for (let i = 0; i < 3; i++) {
      const line = await screen.findByText(/Couldn.t load your cue reliance/);
      fireEvent.click(within(line.closest("[role=alert]") as HTMLElement).getByRole("button", { name: /Try again/ }));
      await waitFor(() => expect(dash).toBe(i + 2));
    }
    await waitFor(() => expect(screen.queryByText(/Couldn.t load your cue reliance/)).toBeNull());
  });
});

