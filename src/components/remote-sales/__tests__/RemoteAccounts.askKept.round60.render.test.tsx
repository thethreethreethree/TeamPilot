// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 60: a paid answer from Ask across the accounts was thrown away by a search the server found nothing
 * for (the whole panel unmounted) and by switching Mine to Team and back. Both now keep it.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

const row = (id: string, name: string) => ({ id, name, openDeals: 1, openAmount: 0, wonDeals: 0, lostDeals: 0, lastCallAt: null, contacts: 0 });
afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

const shown = (text: string) => screen.queryAllByText(text).some((el) => !el.closest("[hidden]"));

describe("RemoteAccounts — Ask answer kept (supervisor round 60)", () => {
  it("survives a search with no match and a Mine / Team switch", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 2, capped: false }));
      if (u.includes("&q=zzz")) return new Response(JSON.stringify({ accounts: [], capped: false }));
      if (u.startsWith("/api/coach/remote/accounts?")) return new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false }));
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Acme is quiet.");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "zzz" } });
    await screen.findByText("No account matches “zzz”.");
    expect(screen.getAllByText("Acme is quiet.").length).toBeGreaterThan(0);
    expect(shown("Acme is quiet.")).toBe(false);
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "" } });
    await screen.findByText("Globex");
    await waitFor(() => expect(shown("Acme is quiet.")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    await waitFor(() => expect(shown("Acme is quiet.")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    await waitFor(() => expect(shown("Acme is quiet.")).toBe(true));
  });
  it("an answer kept after the search changes says the search it was asked under (review round 61)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 1, capped: false }));
      if (u.includes("&q=acme")) return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false }));
      if (u.includes("&q=glob")) return new Response(JSON.stringify({ accounts: [row("2", "Globex")], capped: false }));
      return new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false }));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "acme" } });
    await waitFor(() => expect(screen.queryByText("Globex")).toBeNull());
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Acme is quiet.");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "glob" } });
    const earlier = await screen.findByRole("list", { name: "Earlier conversation" });
    expect(earlier.textContent).toMatch(/searched “acme”/);
  });
});
