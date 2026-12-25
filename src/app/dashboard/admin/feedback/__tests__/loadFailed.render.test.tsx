// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * Admin feedback says when it could not be read (2026-12-24). A failed read showed "No feedback matching your filter",
 * and no answer said nothing at all.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => false }));

import Page from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("admin feedback when a read fails", () => {
  it("a failed read says so instead of 'No feedback', and Try again reads it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ feedback: [] })))));
    render(<Page />);
    expect(await screen.findByText("Couldn't load feedback for this filter.")).toBeTruthy();
    expect(screen.queryByText("No feedback matching your filter.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("No feedback matching your filter.")).toBeTruthy();
  });

  it("no answer is said the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Page />);
    await waitFor(() => expect(screen.getByText("Couldn't load feedback for this filter.")).toBeTruthy());
  });
});
