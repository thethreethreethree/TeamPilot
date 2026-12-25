// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { RemoteContacts } from "../RemoteContacts";

/** C-ENG-25: the contacts list — linked names and accounts, counts, last call; a failed read is said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteContacts", () => {
  it("lists each contact with account, deals, calls and last call, linked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ capped: true, matched: 900, contacts: [
      { id: "c1", name: "Ann", title: "VP Sales", accountId: "a1", accountName: "Acme", deals: 2, calls: 3, lastCallAt: "2026-12-10T10:00:00Z" },
      { id: "c2", name: "Bo", title: null, accountId: null, accountName: null, deals: 0, calls: 0, lastCallAt: null },
    ] }))));
    render(<RemoteContacts />);
    const ann = await screen.findByRole("link", { name: "Ann" });
    expect(ann.getAttribute("href")).toBe("/dashboard/remote-sales/contacts/c1");
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe("/dashboard/remote-sales/accounts/a1");
    const row = ann.closest("tr")!;
    expect(within(row).getByText("2")).toBeTruthy();
    expect(within(row).getByText("3")).toBeTruthy();
    expect(screen.getByText("Never on a call")).toBeTruthy();
    expect(screen.getByText(/Showing the 2 most recently called of 900 contacts/)).toBeTruthy();
  });
  it("says when it couldn't load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<RemoteContacts />);
    expect(await screen.findByText(/Couldn.t load contacts/)).toBeTruthy();
  });
  it("a search that fails drops the earlier cap note with the list (audit 2026-12-15)", async () => {
    let fail = false;
    vi.stubGlobal("fetch", vi.fn(async () => fail ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ capped: true, matched: 900, contacts: [
      { id: "c1", name: "Ann", title: null, accountId: null, accountName: null, deals: 0, calls: 1, lastCallAt: "2026-12-10T10:00:00Z" },
    ] }))));
    render(<RemoteContacts />);
    await screen.findByText(/Showing the 1 most recently called of 900 contacts/);
    fail = true;
    fireEvent.change(screen.getByPlaceholderText("Search contacts"), { target: { value: "zed" } });
    expect(await screen.findByText(/Couldn.t load contacts/)).toBeTruthy();
    expect(screen.queryByText(/most recently called/)).toBeNull();
  });
});

describe("RemoteContacts — Try again (2026-12-24)", () => {
  it("a failed read offers Try again, which reads the list again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ contacts: [{ id: "c1", name: "Ann", title: null, accountId: null, accountName: null, deals: 0, calls: 0, lastCallAt: null }] })))));
    render(<RemoteContacts />);
    await screen.findByText(/Couldn.t load contacts/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Ann" })).toBeTruthy();
  });
});
