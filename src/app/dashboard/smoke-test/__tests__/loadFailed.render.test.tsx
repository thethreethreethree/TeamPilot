// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * The smoke test says when its checklist could not be read (2026-12-24). A failed read showed "No checklist published
 * yet", telling a tester there was nothing to test, and no answer said nothing at all.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => false }));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/components/ui/MentionInput", () => ({ MentionInput: () => null }));

import Page from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("smoke test when the checklist read fails", () => {
  it("a failed read says so instead of 'No checklist published yet', and Try again reads it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ version: null, myResults: {} })))));
    render(<Page />);
    expect(await screen.findByText("Couldn't load the checklist.")).toBeTruthy();
    expect(screen.queryByText("No checklist published yet.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("No checklist published yet.")).toBeTruthy();
  });

  it("no answer is said the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Page />);
    await waitFor(() => expect(screen.getByText("Couldn't load the checklist.")).toBeTruthy());
  });
});
