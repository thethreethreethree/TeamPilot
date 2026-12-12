// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ContactBrief } from "../DealBrief";

/** The contact brief (C-AI-02): nothing is fetched until asked; it says it isn't saved; errors are said, not hidden. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const cite = { sessionId: "s2", seq: 1, atMs: 1000 };

describe("ContactBrief", () => {
  it("writes on click, shows cited points, and says it isn't saved", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ brief: { standing: "Signs off on budget.", happened: [{ text: "Owns the budget.", cites: [cite] }], risks: [], next: [{ text: "Send her the ROI sheet", cites: [cite] }] }, writtenAt: "2026-12-12T10:00:00Z" })));
    vi.stubGlobal("fetch", f);
    render(<ContactBrief contactId="c1" name="Dana" />);
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByText(/It isn.t saved/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Owns the budget.")).toBeTruthy();
    expect(screen.getByText("Send her the ROI sheet")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "[0:01]" })[0]!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s2?t=1");
    expect(screen.getByText(/not saved — it.s gone when you leave this page/)).toBeTruthy();
    expect(f).toHaveBeenCalledWith("/api/coach/remote/contacts/c1/brief", { method: "POST" });
  });
  it("a refused write says why", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Link this contact to a call first — the brief is read from their calls." }), { status: 409 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText(/Link this contact to a call first/)).toBeTruthy();
  });
});
