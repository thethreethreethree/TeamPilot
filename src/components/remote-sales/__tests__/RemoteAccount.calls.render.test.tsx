// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { RemoteAccount } from "../RemoteAccount";

/** The account's calls are read apart from the timeline's newest-300 cut (review 2026-12-20). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const emails = Array.from({ length: 300 }, (_, i) => ({ kind: "activity", at: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(), dealId: "d1", what: "email_received", source: "HubSpot" }));
const call = { kind: "call", at: "2026-11-20T10:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: "d1", contactIds: ["c1"] };

describe("RemoteAccount · calls past the timeline cut", () => {
  it("says the timeline is cut, and Calls and the person filter still reach a call pushed out of it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      account: { id: "a1", name: "Acme" },
      deals: [{ id: "d1", name: "Renewal", status: "open", stage_label: null, amount: null, close_date: null, last_call_at: null, next_call_date: null }],
      contacts: [{ id: "c1", name: "Dana Lee", title: "CFO", rank: 1, accountId: "a1", email: null, phone: null }],
      timeline: emails,
      calls: [call],
      timelineTotal: 301,
    }))));
    render(<RemoteAccount id="a1" />);
    expect(await screen.findByText(/Showing this account.s newest 300 of 301 items/)).toBeTruthy();
    expect(screen.queryByText(/Phone call · Discovery/)).toBeNull();
    expect(screen.getByLabelText("Which person")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Calls" }));
    expect(screen.getByText(/Phone call · Discovery/)).toBeTruthy();
    expect(screen.queryByText(/newest 300 of 301/)).toBeNull();
  });
});
