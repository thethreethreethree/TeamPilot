// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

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

describe("cx62: an Accounts answer says what its accounts were picked by", () => {
  it("an answer asked while the search's list failed to load is not labelled with that search", async () => {
    let searchFails = true;
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ answer: "Globex is quiet.", citations: [], accounts: 2, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) {
        if (u.includes("q=acme")) {
          if (searchFails) return new Response("{}", { status: 500 });
          return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false }));
        }
        return new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "acme" } });
    await screen.findByText(/The last refresh did not finish/);
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Globex is quiet.");
    // The question went out with no ids: it was about every account, not the "acme" search.
    expect(bodies[0]!.ids).toBeUndefined();
    searchFails = false;
    fireEvent.click(screen.getAllByRole("button", { name: /Try again/ })[0]!);
    const earlier = await screen.findByRole("list", { name: "Earlier conversation" });
    expect(earlier.textContent).not.toMatch(/searched “acme”/);
  });

  it("after the search's list failed to load, a filter that narrows the accounts on screen narrows the question too", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 1, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) {
        if (u.includes("q=acme")) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ accounts: [row("1", "Acme"), { ...row("2", "Globex"), openDeals: 0 }], capped: false }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "acme" } });
    await screen.findByText(/The last refresh did not finish/);
    fireEvent.click(screen.getByLabelText(/Open deals only/));
    await waitFor(() => expect(screen.queryByText("Globex")).toBeNull());
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Acme is quiet.");
    // On screen: Acme only. The question must not go out about every account.
    expect(bodies[0]!.ids).toEqual(["1"]);
  });
});
