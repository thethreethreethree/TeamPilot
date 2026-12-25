// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { BRIEF_FREED, BRIEF_RUNNING, ContactBrief } from "../DealBrief";

/** The contact brief (C-AI-02): nothing is fetched until asked; it says it isn't saved; errors are said, not hidden. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
  it("Gong builder 5: reads the record as its own source; a record cite shows its words; a record not open is said", async () => {
    const body = (recordIncluded: boolean) => ({ brief: { standing: "", happened: [{ text: "Owns the budget.", cites: [cite] }], risks: [{ text: "Taken off Gutters.", cites: [{ record: 3, text: "2026-12-04: taken off Gutters" }] }], next: [] }, writtenAt: "2026-12-12T10:00:00Z", calls: 2, recordIncluded });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body(true)))));
    render(<ContactBrief contactId="c1" name="Dana" />);
    expect(screen.getByText(/reads the calls Dana was on and Dana.s record/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("[record: 2026-12-04: taken off Gutters]")).toBeTruthy();
    expect(screen.getByText("Read from 2 calls and Dana's record.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body(false)))));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Read from 2 calls only: Dana's record isn't open to you, so it was left out.")).toBeTruthy();
  });
  it("a lost answer holds Write a brief until the route's time is up since the press; a stopped run frees it at once", async () => {
    let now = 5_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    const line = await screen.findByText(BRIEF_RUNNING);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
    now += 105_001;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(BRIEF_FREED)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>gateway timeout</html>", { status: 504 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText(BRIEF_FREED)).toBeTruthy();
  });
  it("a second press's 409 building says the route's sentence and holds the button", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("This is still being worked on. Check again in a minute.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("a refused write says why", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Link this contact to a call first — the brief is read from their calls." }), { status: 409 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    const msg = await screen.findByText(/Link this contact to a call first/);
    expect(msg.getAttribute("role")).toBe("alert");
  });
});
