// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { QuarterReview } from "@/components/remote-sales/QuarterReview";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** C-DASH-06: the quarter against the last and a year ago, folded, printable alone. */
const won = (amount: number, closedOn: string): FDeal => ({ repId: "a", status: "won", amount, createdAt: "2025-06-01", closedOn });
const deals: FDeal[] = [won(2000, "2026-10-10"), won(1000, "2026-08-10"), won(500, "2025-11-10")];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.printOnly;
});

describe("QuarterReview", () => {
  it("is folded, then compares closed won in words and states the board's headline", () => {
    render(<QuarterReview deals={deals} period="2026-Q4" today="2026-11-15" scopeLabel="Team" headline={{ target: 4000, commit: 3000, bestCase: null }} />);
    const summary = screen.getByText("Quarter in review — for leadership");
    expect(summary.closest("details")?.open).toBe(false);
    fireEvent.click(summary);
    const box = screen.getByRole("region", { name: "Quarter in review" });
    expect(box.textContent).toContain("Team · 2026 Q4 (so far)");
    expect(box.textContent).toContain("50% closed");
    expect(box.textContent).toContain("Best case not submitted");
    const row = within(box).getByText("Closed won").closest("tr")!;
    expect(row.textContent).toContain("up 100%"); // 2000 vs 1000 last quarter
    expect(row.textContent).toContain("up 300%"); // 2000 vs 500 a year ago
    expect(within(box).getByText("Win rate").closest("tr")!.textContent).toContain("—");
  });

  it("prints this section alone and clears the marker after printing", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.documentElement.dataset.printOnly).toBe("quarter-review");
    });
    render(<QuarterReview deals={deals} period="2026-Q4" today="2026-11-15" scopeLabel="You" repId="a" headline={{ target: null, commit: null, bestCase: null }} />);
    fireEvent.click(screen.getByText("Quarter in review — for leadership"));
    expect(screen.getByRole("region", { name: "Quarter in review" }).getAttribute("data-print-target")).toBe("quarter-review");
    fireEvent.click(screen.getByRole("button", { name: "Print for leadership" }));
    expect(print).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("afterprint"));
    expect(document.documentElement.dataset.printOnly).toBeUndefined();
  });

  it("says so when nothing closed or opened", () => {
    render(<QuarterReview deals={[]} period="2026-Q4" today="2026-11-15" scopeLabel="Team" headline={{ target: null, commit: null, bestCase: null }} />);
    fireEvent.click(screen.getByText("Quarter in review — for leadership"));
    expect(screen.getByText("No deals closed or opened in these three quarters yet.")).toBeTruthy();
  });
});
