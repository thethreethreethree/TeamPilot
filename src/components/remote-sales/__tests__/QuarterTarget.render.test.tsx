// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QuarterTarget } from "../QuarterTarget";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** C-DEAL-75: the deal board's quarter line — won of target, coverage — for yours, the team's or one rep's pipeline. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals: FDeal[] = [
  { id: "w", repId: "me", status: "won", amount: 500, closedAt: "2026-10-05T00:00:00Z" },
  { id: "a", repId: "me", status: "open", amount: 1000, closeDate: "2026-11-20" },
  { id: "b", repId: "ana", status: "won", amount: 300, closedAt: "2026-11-02T00:00:00Z" },
];
const forecast = (targets: unknown[]) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ viewerId: "me", categories: {}, targets }))));

describe("QuarterTarget", () => {
  it("yours: your won of your target, the share, and coverage; Open forecast switches the view", async () => {
    forecast([{ userId: "me", period: "2026-Q4", amount: 2000 }]);
    const open = vi.fn();
    render(<QuarterTarget deals={deals} whose="mine" today="2026-11-15" onOpenForecast={open} />);
    const q = await screen.findByLabelText("This quarter");
    expect(q.textContent).toContain("$500 won of $2,000 target(25%)");
    expect(q.textContent).toContain("0.6× pipeline coverage");
    fireEvent.click(screen.getByRole("button", { name: "Open forecast" }));
    expect(open).toHaveBeenCalled();
  });
  it("team: the team target when set, every deal shown", async () => {
    forecast([{ userId: "me", period: "2026-Q4", amount: 4000, team: true }, { userId: "me", period: "2026-Q4", amount: 2000 }]);
    render(<QuarterTarget deals={deals} whose="team" today="2026-11-15" onOpenForecast={() => {}} />);
    expect((await screen.findByLabelText("This quarter")).textContent).toContain("$800 won of $4,000 target(20%)");
  });
  it("team with no team target: the sum of everyone shown and the viewer, as the Forecast board", async () => {
    forecast([{ userId: "me", period: "2026-Q4", amount: 2000 }, { userId: "ana", period: "2026-Q4", amount: 1000 }]);
    render(<QuarterTarget deals={deals.filter((d) => d.repId === "ana")} whose="team" today="2026-11-15" onOpenForecast={() => {}} />);
    expect((await screen.findByLabelText("This quarter")).textContent).toContain("$300 won of $3,000 target(10%)");
  });
  it("no target: what was won, and that no target is set; a failed read is said", async () => {
    forecast([]);
    render(<QuarterTarget deals={deals} whose="ana" today="2026-11-15" onOpenForecast={() => {}} />);
    expect((await screen.findByLabelText("This quarter")).textContent).toContain("$300 won · no target set for this quarter");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<QuarterTarget deals={deals} whose="mine" today="2026-11-15" onOpenForecast={() => {}} />);
    expect(await screen.findByText(/Couldn.t read this quarter.s target/)).toBeTruthy();
  });
});
