// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { DealAccountContacts } from "../DealAccountContacts";

/**
 * A deal's account and contacts (0370). Pinned: an account by typed name or by picking an existing one; a role change
 * and a removal are events; saving a contact's email re-reads the deal without writing a deal event (it once re-posted
 * the contact's role as a refresh, an extra event each time).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const C = { id: "c1", name: "Dana Smith", title: "VP Sales", rank: "vp", role: "champion", email: null, phone: null };
function setup() {
  const post = vi.fn(async () => true);
  const reload = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("/accounts")) return new Response(JSON.stringify({ accounts: [{ id: "a1", name: "Acme" }] }));
    if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
    return new Response(JSON.stringify({ flows: [] }));
  }));
  render(<DealAccountContacts dealId="d1" account={null} contacts={[C]} busy={false} post={post} reload={reload} />);
  return { post, reload };
}

describe("DealAccountContacts", () => {
  it("sets the account by a typed name, or by picking an existing one", async () => {
    const { post } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Set the account" }));
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Acme Inc." } });
    fireEvent.click(screen.getByRole("button", { name: "Use this name" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ action: "account", name: "Acme Inc." }));
    fireEvent.click(screen.getByRole("button", { name: "Set the account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Acme" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ action: "account", accountId: "a1" }));
  });
  it("a role change and a removal are posted as contact events", () => {
    const { post } = setup();
    fireEvent.change(screen.getByLabelText("Dana Smith's role on this deal"), { target: { value: "decision_maker" } });
    expect(post).toHaveBeenCalledWith({ action: "contact", contactId: "c1", role: "decision_maker" });
    fireEvent.click(screen.getByLabelText("Take Dana Smith off this deal"));
    expect(post).toHaveBeenCalledWith({ action: "contact", contactId: "c1", role: "removed" });
  });
  it("saving a contact's email re-reads the deal and writes no deal event", async () => {
    const { post, reload } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Email, phone/ }));
    const email = screen.getByLabelText("Dana Smith's email");
    fireEvent.change(email, { target: { value: "dana@example.com" } });
    fireEvent.blur(email);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(post).not.toHaveBeenCalled();
  });
  it("suggests people heard on the account's calls (F26.6); Add to deal gives them a role; a failed read says so", async () => {
    const post = vi.fn(async () => true);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ flows: [] }))));
    render(<DealAccountContacts dealId="d1" account={{ id: "a1", name: "Acme" }} contacts={[C]} busy={false} post={post} reload={vi.fn()} suggested={[{ id: "c9", name: "Sam Lee", title: "CFO", rank: "c_level", calls: 3, lastCallAt: "2026-11-20T00:00:00Z" }]} />);
    const box = screen.getByLabelText("Heard on this account's calls");
    expect(box.textContent).toMatch(/Sam Lee.*CFO.*C-level.*on 3 calls/);
    fireEvent.click(screen.getByRole("button", { name: "Add to deal" }));
    expect(post).toHaveBeenCalledWith({ action: "contact", contactId: "c9", role: "other" });
    cleanup();
    render(<DealAccountContacts dealId="d1" account={{ id: "a1", name: "Acme" }} contacts={[C]} busy={false} post={post} reload={vi.fn()} suggested={null} />);
    expect(screen.getByText(/Couldn.t check who else was on this account.s calls/)).toBeTruthy();
  });
});

describe("C-DEAL-73: who was on the deal's calls", () => {
  const att = { on: 1, of: 2, last: "2026-11-20T10:00:00Z", marks: [{ sessionId: "s1", at: "2026-11-01T10:00:00Z", on: false }, { sessionId: "s2", at: "2026-11-20T10:00:00Z", on: true }] };
  it("shows each contact's calls out of the deal's, and says when it couldn't check", () => {
    const { unmount } = render(<DealAccountContacts dealId="d1" account={null} contacts={[C]} busy={false} post={vi.fn()} reload={vi.fn()} attendance={{ [C.id]: att }} />);
    expect(screen.getByLabelText(`${C.name} was on 1 of 2 calls`).textContent).toMatch(/on 1 of 2 calls · last/);
    unmount();
    render(<DealAccountContacts dealId="d1" account={null} contacts={[C]} busy={false} post={vi.fn()} reload={vi.fn()} attendance={null} />);
    expect(screen.getByText(/Couldn.t check who was on this deal.s calls/)).toBeTruthy();
  });
});

// C-DEAL-47: the buying committee at a glance.
describe("buying committee strip", () => {
  const mk = (id: string, role: string, rank: string) => ({ id, name: id.toUpperCase(), title: null, rank, role });
  const att = (on: number, of: number, last: string | null) => ({ on, of, last, marks: [] });
  it("shows covered roles in green and missing ones in amber, and how many were on a call lately", () => {
    const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
    render(<DealAccountContacts dealId="d1" account={null} contacts={[mk("a", "champion", "manager"), mk("b", "user", "unknown")]} busy={false} post={vi.fn()} reload={vi.fn()}
      attendance={{ a: att(1, 2, recent), b: att(1, 2, recent) }} />);
    const strip = screen.getByLabelText("Buying committee");
    expect(within(strip).getByText(/champion/).className).toContain("emerald");
    expect(within(strip).getByText(/decision maker/).className).toContain("amber");
    expect(within(strip).getByText("2 of 2 on a call in the last 30 days")).toBeTruthy();
    expect(screen.queryByText(/Single-threaded/)).toBeNull();
  });
  it("warns when every call has been with one person", () => {
    render(<DealAccountContacts dealId="d1" account={null} contacts={[mk("a", "champion", "vp"), mk("b", "user", "unknown")]} busy={false} post={vi.fn()} reload={vi.fn()}
      attendance={{ a: att(3, 3, new Date().toISOString()), b: att(0, 3, null) }} />);
    expect(screen.getByText(/Single-threaded/)).toBeTruthy();
  });
  it("a new contact whose add to the deal fails is offered as a pick, never made twice (Accounts review 2026-12-21)", async () => {
    const post = vi.fn(async () => false); // the add to the deal is refused
    const made: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/coach/remote/contacts") && init?.method === "POST") {
        made.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "c7" }));
      }
      return new Response(JSON.stringify({ contacts: [], flows: [] }));
    }));
    render(<DealAccountContacts dealId="d1" account={{ id: "a1", name: "Acme" }} contacts={[C]} busy={false} post={post} reload={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Add a contact/ }));
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Sam" } });
    fireEvent.click(screen.getByRole("button", { name: /New contact .Sam./ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ action: "contact", contactId: "c7", role: "other" }));
    // The form is still open, the name is cleared so New contact is gone, and Sam is a pick that retries the add.
    expect(screen.queryByRole("button", { name: /New contact/ })).toBeNull();
    expect(screen.getByText(/Sam is saved as a contact/)).toBeTruthy();
    fireEvent.click(within(screen.getByLabelText("Existing contacts")).getByRole("button", { name: /Sam/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(made).toHaveLength(1);
  });
});
