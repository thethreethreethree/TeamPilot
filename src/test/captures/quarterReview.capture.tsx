// @vitest-environment jsdom
import { describe, it } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";
import { QuarterReview } from "@/components/remote-sales/QuarterReview";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

/** C-DASH-06: the quarter in review, opened, beside the last quarter and a year ago. Synthetic deals. */
const w = (amount: number | null, createdAt: string, closedOn: string): FDeal => ({ repId: "a", status: "won", amount, createdAt, closedOn });
const l = (closedOn: string): FDeal => ({ repId: "a", status: "lost", amount: 800, createdAt: "2025-01-01", closedOn });
const deals: FDeal[] = [
  w(12000, "2026-09-10", "2026-10-14"), w(8000, "2026-08-01", "2026-10-30"), w(5000, "2026-10-01", "2026-11-09"), l("2026-10-03"), l("2026-11-02"),
  w(9000, "2026-06-01", "2026-07-20"), w(6000, "2026-05-01", "2026-08-15"), l("2026-07-02"), l("2026-08-09"), l("2026-09-01"), l("2026-09-20"),
  w(7000, "2025-08-01", "2025-10-20"), l("2025-11-11"),
  { repId: "a", status: "open", amount: 15000, createdAt: "2026-10-20", closeDate: "2026-12-20" },
];

describe("capture", () => {
  it("quarter in review", () => {
    stubBrowserApis();
    const { container } = render(
      <div className="p-4">
        <QuarterReview deals={deals} period="2026-Q4" today="2026-11-15" scopeLabel="Team" headline={{ target: 40000, commit: 32000, bestCase: 45000 }} />
      </div>,
    );
    fireEvent.click(screen.getByText("Quarter in review — for leadership"));
    capture("quarter-review", container, { width: 1000, height: 520 });
  });
});
