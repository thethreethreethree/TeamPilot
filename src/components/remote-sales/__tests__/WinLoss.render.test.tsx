// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { WinLossBreakdown, type WinLossDeal } from "../WinLoss";

/** Win/loss on the Forecast tab (founder picker 2026-12-12; C-DEAL-45, C-DASH-10): by rep, by source, rows open deals. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const d = (id: string, repId: string, status: WinLossDeal["status"], source: string | null = null): WinLossDeal => ({
  id, repId, name: `Deal ${id}`, status, amount: 100, callCount: 2, source, createdAt: "2026-10-01T00:00:00Z", closedAt: status === "open" ? null : "2026-11-01T00:00:00Z",
});
const deals = [d("1", "r1", "won", "Webinar"), d("2", "r1", "won", "Webinar"), d("3", "r1", "lost"), d("4", "r1", "won"), d("5", "r1", "lost"), d("6", "r2", "lost", "Referral"), d("7", "r2", "open")];

describe("WinLossBreakdown", () => {
  it("a team view breaks closed deals down by rep and by lead source; a row opens its deals", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ mentions: {}, withCalls: [] }))));
    const opened: string[] = [];
    render(<WinLossBreakdown whose="team" prospects={deals} onOpen={(id) => opened.push(id)} nameOf={(id) => (id === "r1" ? "Ana" : "Bo")} />);
    expect(screen.getByText(/3 won, 3 lost/)).toBeTruthy();
    const byRep = screen.getByLabelText("By rep");
    expect(byRep.textContent).toMatch(/Ana3260%/);
    expect(byRep.textContent).toMatch(/Bo01too few to read/);
    expect(screen.getByLabelText("By lead source").textContent).toMatch(/Webinar20.*Referral01.*No source12/);
    fireEvent.click(screen.getByRole("button", { name: "Bo" }));
    fireEvent.click(screen.getByRole("button", { name: /Deal 6 · lost/ }));
    expect(opened).toEqual(["6"]);
  });
  it("your own pipeline has no by-rep breakdown (it would be one row); nothing closed shows nothing", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ mentions: {}, withCalls: [] }))));
    render(<WinLossBreakdown whose="mine" prospects={deals} onOpen={() => {}} nameOf={() => null} />);
    expect(screen.queryByLabelText("By rep")).toBeNull();
    cleanup();
    const { container } = render(<WinLossBreakdown whose="team" prospects={[d("7", "r2", "open")]} onOpen={() => {}} nameOf={() => null} />);
    expect(container.textContent).toBe("");
  });
});
