// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 50: Ask across the accounts kept its held question when Mine switched to Team, because the panel was the
 * same one with a new scope and its holds lived in memory. The panel is now a new one per scope (key), so a hold from
 * Mine is not shown, and does not hold the button, under Team.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

const row = (id: string, name: string) => ({ id, name, openDeals: 1, openAmount: 0, wonDeals: 0, lostDeals: 0, lastCallAt: null, contacts: 0 });
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteAccounts — Ask across the accounts per Mine / Team (review round 50)", () => {
  it("a question held under Mine is not shown under Team", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST" && u === "/api/coach/remote/ask-accounts") {
        posts.push(JSON.parse(init.body!).scope);
        return new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 });
      }
      if (u.startsWith("/api/coach/remote/accounts?")) return new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false }));
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/^The answer to “Which are going quiet\?” is already being written/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    await screen.findByText("Acme");
    // Mine's panel stays mounted but hidden (supervisor round 60), so its line is never shown under Team.
    await waitFor(() => expect(screen.getAllByText(/^The answer to “Which are going quiet\?”/).every((el) => el.closest("[hidden]"))).toBe(true));
    expect(posts).toEqual(["mine"]);
  });
});
