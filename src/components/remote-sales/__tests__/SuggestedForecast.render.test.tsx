// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { SuggestedForecast } from "../SuggestedForecast";
import { resetDealOddsCache } from "../DealOdds";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** C-FCST-21: the suggestion with its parts, the not-enough-history case, and a failed read said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetDealOddsCache();
});
const table = { closed: 12, byLevel: { ok: { won: 8, lost: 2 }, at_risk: { won: 0, lost: 2 }, watch: { won: 0, lost: 0 } } };
const deals: FDeal[] = [
  { id: "w", repId: "me", status: "won", amount: 500, closedAt: "2026-10-05T00:00:00Z" },
  { id: "a", repId: "me", status: "open", amount: 1000, closeDate: "2026-11-20" },
];

describe("SuggestedForecast", () => {
  it("shows closed won plus the open deals at the team's odds", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ table }))));
    render(<SuggestedForecast deals={deals} categories={{}} period="2026-Q4" judge={() => "ok"} who={[{ label: "You", userId: "me" }]} />);
    expect(await screen.findByText("$1,250")).toBeTruthy();
    expect(screen.getByText(/\$500 closed won plus \$750 expected from 1 open deal/)).toBeTruthy();
    expect(screen.getByText(/not a number filled in for you/)).toBeTruthy();
  });
  it("too little history at a deal's level gives no number", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ table }))));
    render(<SuggestedForecast deals={deals} categories={{}} period="2026-Q4" judge={() => "watch"} who={[{ label: "Team" }]} />);
    expect(await screen.findByText(/not enough closed deals yet that last read Watch/)).toBeTruthy();
  });
  it("a failed read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<SuggestedForecast deals={deals} categories={{}} period="2026-Q4" judge={() => "ok"} who={[{ label: "You", userId: "me" }]} />);
    expect(await screen.findByText(/no suggested forecast/)).toBeTruthy();
  });
});
