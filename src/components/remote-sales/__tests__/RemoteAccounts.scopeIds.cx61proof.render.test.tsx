// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * cx61 proof: with a search (or filter) on, switching Team -> Mine renders once with Team's rows still on screen, and that
 * render writes Team-derived ids into askIds.current.mine. Mine's AskAccounts sees its idsKey change, so (a) its live
 * conversation is demoted to "earlier, read only" and (b) an answer in flight is dropped by the generation bump.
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

const list = (u: string) => {
  const team = u.includes("scope=team");
  return new Response(JSON.stringify({ accounts: team ? [row("1", "Acme"), row("3", "Arcadia")] : [row("1", "Acme")], capped: false }));
};
const minePanel = () => screen.getAllByRole("region", { name: "Ask about these accounts" })[0]!;

describe("RemoteAccounts — Mine's Ask across a Team round trip with a search on (cx61 proof)", () => {
  it("keeps Mine's conversation live (not demoted to read-only) after Mine -> Team -> Mine", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 1, capped: false }));
      if (u.startsWith("/api/coach/remote/accounts?")) return list(u);
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "a" } });
    await waitFor(() => expect(screen.getByLabelText("Question about these accounts").getAttribute("placeholder")).toMatch(/1 filtered account/));
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Acme is quiet.");
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    await screen.findByText("Arcadia");
    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    await waitFor(() => expect(screen.queryByText("Arcadia")).toBeNull());
    const panel = minePanel();
    expect(within(panel).queryByRole("list", { name: "Earlier conversation" })).toBeNull();
    expect(within(within(panel).getByRole("list", { name: "This conversation" })).getByText("Acme is quiet.")).toBeTruthy();
  });

  it("does not drop a Mine answer still in flight across Mine -> Team -> Mine", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 1, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) return list(u);
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "a" } });
    await waitFor(() => expect(screen.getByLabelText("Question about these accounts").getAttribute("placeholder")).toMatch(/1 filtered account/));
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    await screen.findByText("Arcadia");
    fireEvent.click(screen.getByRole("button", { name: "Mine" }));
    await waitFor(() => expect(screen.queryByText("Arcadia")).toBeNull());
    release!();
    await waitFor(() => expect(within(minePanel()).getByText("Acme is quiet.")).toBeTruthy());
  });
  it("keeps (in Earlier) a paid answer that lands after a filter changed the accounts in view", async () => {
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ answer: "Acme is quiet.", citations: [], accounts: 2, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) return new Response(JSON.stringify({ accounts: [row("1", "Acme"), { ...row("2", "Globex"), openDeals: 0 }], capped: false }));
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.click(screen.getByLabelText(/Open deals only/));
    await waitFor(() => expect(screen.getByLabelText("Question about these accounts").getAttribute("placeholder")).toMatch(/1 filtered account/));
    release!();
    // Round 60 keeps a finished conversation when the accounts change; an answer still on its way is paid for too.
    await waitFor(() => expect(screen.queryByText("Acme is quiet.")).not.toBeNull(), { timeout: 1500 });
  });
});
