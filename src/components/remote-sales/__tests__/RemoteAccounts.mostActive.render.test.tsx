// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * C-ENG-25 (2026-12-26): "Most active" orders the accounts by the activity score the Activity column shows, says what
 * the score is, and shows each account's number; "Most recent" goes back to the server's order.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

const row = (id: string, name: string, activity?: object) => ({ id, name, openDeals: 1, openAmount: 0, wonDeals: 0, lostDeals: 0, lastCallAt: null, contacts: 0, ...(activity ? { activity } : {}) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteAccounts · Most active (C-ENG-25)", () => {
  it("orders by score, says what it is, shows the number, and goes back", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      row("1", "Quiet", { level: "low", score: 10, calls90: 1 }),
      row("2", "Unread"),
      row("3", "Busy", { level: "high", score: 80, calls90: 6 }),
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Busy");
    const names = () => within(screen.getByRole("table")).getAllByRole("link").map((a) => a.textContent);
    expect(names()).toEqual(["Quiet", "Unread", "Busy"]);
    fireEvent.click(screen.getByRole("button", { name: "Most active" }));
    expect(names()).toEqual(["Busy", "Quiet", "Unread"]);
    expect(screen.getByText("By activity score: two-way calls in the last 90 days, recent ones counting more")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("High · 80")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Most recent" }));
    expect(names()).toEqual(["Quiet", "Unread", "Busy"]);
    expect(within(screen.getByRole("table")).queryByText("High · 80")).toBeNull();
  });
});
