// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { WinningEmails, resetWinningEmails } from "../WinningEmails";

/** C-ENG-48: read only when opened; Use this hands the subject and text over; none yet and a failed read are said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetWinningEmails();
});
const row = { flowId: "f1", flowName: "After the call", stepIndex: 0, title: "Recap", body: "Thanks for today", sent: 12, replied: 4, won: 2 };

describe("WinningEmails", () => {
  it("reads when opened and hands the chosen email to the step", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ emails: [row], considered: 3, days: 365, minSent: 10 })));
    vi.stubGlobal("fetch", f);
    const onUse = vi.fn();
    render(<WinningEmails onUse={onUse} />);
    expect(f).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Emails that worked"));
    expect(await screen.findByText(/Sent 12 times · 4 replied · 2 deals won after it/)).toBeTruthy();
    expect(screen.getByText(/not that it alone won/)).toBeTruthy();
    fireEvent.click(screen.getByText("Use this"));
    expect(onUse).toHaveBeenCalledWith({ title: "Recap", body: "Thanks for today" });
  });
  it("says when nothing qualifies yet, and when the read failed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ emails: [], considered: 0, days: 365, minSent: 10 }))));
    render(<WinningEmails onUse={vi.fn()} />);
    fireEvent.click(screen.getByText("Emails that worked"));
    expect(await screen.findByText(/No flow email has been sent 10 times/)).toBeTruthy();
    cleanup();
    resetWinningEmails();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<WinningEmails onUse={vi.fn()} />);
    fireEvent.click(screen.getByText("Emails that worked"));
    expect(await screen.findByText(/Couldn.t read which emails worked/)).toBeTruthy();
  });
});
