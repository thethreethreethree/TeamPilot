// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { DealAccountContacts, AddContact } from "../DealAccountContacts";

/**
 * 2026-12-24 sweep: the account picker and the contact finder said they could not load, with nothing to press. Each now
 * has Try again, which hides the notice and searches once more; a second failure puts the notice back.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const bad = () => new Response("{}", { status: 500 });
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;

describe("DealAccountContacts searches offer Try again", () => {
  it("the account picker searches again and lists the accounts", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/accounts")) return down ? bad() : ok({ accounts: [{ id: "a1", name: "Acme" }] });
      return ok({ flows: [] });
    }));
    render(<DealAccountContacts dealId="d1" account={null} contacts={[]} busy={false} post={vi.fn(async () => true)} reload={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Set the account" }));
    const line = await lineOf(/Couldn.t load your accounts to pick from/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Acme" })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your accounts/)).toBeNull();
  });

  it("the contact finder searches again; a second failure shows the notice again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/contacts")) {
        reads += 1;
        return reads < 3 ? bad() : ok({ contacts: [{ id: "c9", name: "Lee Park", title: null }] });
      }
      return ok({});
    }));
    render(<AddContact accountId="a1" onPicked={() => {}} onError={() => {}} onCancel={() => {}} />);
    let line = await lineOf(/Couldn.t load existing contacts/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(reads).toBe(2));
    line = await lineOf(/Couldn.t load existing contacts/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Lee Park/ })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load existing contacts/)).toBeNull();
  });
});
