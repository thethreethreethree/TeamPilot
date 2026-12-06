// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { RemoteAccount } from "../RemoteAccount";

/**
 * The account timeline shows emails, messages and meetings logged from other tools (0438, Gong F4.7): what happened,
 * on which deal, from which tool, linking to the deal; "Emails & messages" shows only those.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteAccount · activities", () => {
  it("shows a logged email with its deal and tool, and filters to them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      account: { id: "a1", name: "Acme" },
      deals: [{ id: "d1", name: "Renewal", status: "open", stage_label: null, amount: null, close_date: null, last_call_at: null, next_call_date: null }],
      contacts: [],
      timeline: [
        { kind: "activity", at: "2026-11-21T10:00:00Z", dealId: "d1", what: "email_received", source: "HubSpot" },
        { kind: "call", at: "2026-11-20T10:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: "d1" },
      ],
    }))));
    render(<RemoteAccount id="a1" />);
    const email = await screen.findByText(/Email received · Renewal/);
    expect(email.closest("a")!.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
    expect(screen.getByText(/from HubSpot/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Emails & messages" }));
    expect(screen.getByText(/Email received · Renewal/)).toBeTruthy();
    expect(screen.queryByText(/Phone call · Discovery/)).toBeNull();
  });
});
