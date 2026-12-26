// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

const row = (id: string, name: string) => ({ id, name, openDeals: 1, openAmount: 0, wonDeals: 0, lostDeals: 0, lastCallAt: null, contacts: 0 });
afterEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); cleanup(); vi.unstubAllGlobals(); });

/** Supervisor round 62 (probe copied in): an Earlier answer names the search its accounts came from, not the box's. */
describe("Accounts: the label on an earlier answer (supervisor round 62)", () => {
  it("an answer asked while a search failed is not labelled with that search (P3)", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body));
        posts.push(b);
        return new Response(JSON.stringify({ answer: "Both are quiet.", citations: [], accounts: b.ids ? b.ids.length : 2, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) {
        if (u.includes("q=acme")) return new Response("{}", { status: 500 });
        if (u.includes("q=glob")) return new Response(JSON.stringify({ accounts: [row("2", "Globex")], capped: false }));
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
    await screen.findByText("Both are quiet.");
    expect(posts[0]?.ids).toBeUndefined();
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "glob" } });
    await waitFor(() => expect(screen.queryByText("Acme")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("list", { name: "Earlier conversation" })).not.toBeNull());
    const label = screen.getAllByText(/Based on 2 accounts/).map((n) => n.textContent);
    expect(label.join(" ")).not.toMatch(/searched “acme”/);
  });
  it("a filter ticked and then unticked is not counted as on (review round 62)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ answer: "Globex is quiet.", citations: [], accounts: b.ids ? b.ids.length : 2, capped: false }));
      }
      if (u.startsWith("/api/coach/remote/accounts?")) {
        if (u.includes("q=glob")) return new Response(JSON.stringify({ accounts: [row("2", "Globex")], capped: false }));
        if (u.includes("q=acme")) return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false }));
        return new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false }));
      }
      return new Response(JSON.stringify({}));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.click(screen.getByLabelText(/Open deals only/));
    fireEvent.click(screen.getByLabelText(/Open deals only/));
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "glob" } });
    await waitFor(() => expect(screen.queryByText("Acme")).toBeNull());
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Globex is quiet.");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "acme" } });
    await waitFor(() => expect(screen.queryByText("Globex")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("list", { name: "Earlier conversation" })).not.toBeNull());
    const earlier = screen.getByRole("list", { name: "Earlier conversation" }).textContent ?? "";
    expect(earlier).toMatch(/searched “glob”/);
    expect(earlier).not.toMatch(/filter/);
  });
});
