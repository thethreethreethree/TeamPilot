// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { RenewalForecastPanel } from "../RenewalForecastPanel";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** Renewals on the forecast board (C-FCST-17): hidden until a deal is a renewal; the quarter's numbers when there are. */
afterEach(() => cleanup());
const r = (o: Partial<FDeal>): FDeal => ({ repId: "r1", status: "open", amount: 100, dealType: "renewal", ...o });

describe("RenewalForecastPanel", () => {
  it("hidden when no deal on the board is a renewal", () => {
    const { container } = render(<RenewalForecastPanel deals={[{ repId: "r1", status: "open", amount: 1, dealType: "upsell" }]} period="2026-Q4" today="2026-12-13" />);
    expect(container.textContent).toBe("");
  });
  it("shows renewed, churned, open with overdue, and retention so far and at most", () => {
    render(<RenewalForecastPanel deals={[r({ status: "won", amount: 300, closedAt: "2026-11-02T00:00:00Z" }), r({ status: "lost", amount: 100, closedAt: "2026-10-02T00:00:00Z" }), r({ closeDate: "2026-12-01", amount: 200 })]} period="2026-Q4" today="2026-12-13" />);
    expect(screen.getByText("Renewals in 2026 Q4")).toBeTruthy();
    expect(screen.getByText("75%")).toBeTruthy();
    expect(screen.getByText("at most 83%")).toBeTruthy();
    expect(screen.getByText(/1 deal, 1 past close date/)).toBeTruthy();
  });
  it("a renewal elsewhere but none this quarter says so", () => {
    render(<RenewalForecastPanel deals={[r({ closeDate: "2027-02-01" })]} period="2026-Q4" today="2026-12-13" />);
    expect(screen.getByText("No renewal closes in 2026 Q4.")).toBeTruthy();
  });
});
