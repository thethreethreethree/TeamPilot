// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { RemoteAccount } from "@/components/remote-sales/RemoteAccount";

/**
 * cx54 (survivor M14): when the only contactable person's deals couldn't be read (dealIds null), the page must say
 * "couldn't check their deals" and must NOT tell the rep to "add them to one of this account's open deals first" — that
 * would be a failed read dressed as "on no deal". The shipped test always has another person with dealIds [] beside
 * the null one, so dropping the Array.isArray guard passed it.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deal = { id: "d1", name: "Renewal 2027", status: "open", stage_label: null, amount: null, close_date: null, last_call_at: null, next_call_date: null };

describe("RemoteAccount · a failed deals read is not 'on no deal' (cx54)", () => {
  it("says it couldn't check, and gives no add-them-to-a-deal advice", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ account: { id: "a1", name: "Acme" }, deals: [deal], contacts: [{ id: "c5", name: "Eve", title: null, rank: "individual", doNotContact: false, dealIds: null }], timeline: [] }))));
    render(<RemoteAccount id="a1" />);
    expect(await screen.findByText("couldn't check their deals")).toBeTruthy();
    expect(screen.queryByText(/put someone else in a flow/)).toBeNull();
  });
});
