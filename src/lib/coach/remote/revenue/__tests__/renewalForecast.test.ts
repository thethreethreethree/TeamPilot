import { describe, it, expect } from "vitest";
import { renewalForecast } from "../renewalForecast";
import type { FDeal } from "../forecast";

/** Renewal and retention forecast (C-FCST-17): renewals by quarter — renewed, churned, open; retention so far and at most. */
const r = (o: Partial<FDeal>): FDeal => ({ repId: "r1", status: "open", amount: 100, dealType: "renewal", ...o });
const Q = "2026-Q4";
const TODAY = "2026-12-13";

describe("renewalForecast", () => {
  it("counts the quarter's renewals: decided by when they closed, open by close date; overdue and unpriced said", () => {
    const f = renewalForecast([
      r({ status: "won", amount: 300, closedAt: "2026-11-02T10:00:00Z", closeDate: "2026-09-30" }),
      r({ status: "lost", amount: 100, closedAt: "2026-10-15T10:00:00Z" }),
      r({ status: "open", amount: 200, closeDate: "2026-12-01" }),
      r({ status: "open", amount: null, closeDate: "2026-12-30" }),
      r({ status: "won", amount: 999, closedAt: "2026-07-01T10:00:00Z" }), // last quarter
      r({ status: "open", amount: 999, closeDate: "2027-01-05" }), // next quarter
      r({ status: "won", amount: 999, closedAt: "2026-11-02T10:00:00Z", dealType: "upsell" }), // not a renewal
    ], Q, TODAY);
    expect(f).toEqual({
      due: 4, renewed: { count: 1, amount: 300 }, churned: { count: 1, amount: 100 }, open: { count: 2, amount: 200 },
      overdue: 1, unpriced: 1, retentionSoFar: 0.75, retentionAtMost: 500 / 600,
    });
  });
  it("nothing decided or due: rates are null, never 0% or 100%", () => {
    expect(renewalForecast([], Q, TODAY)).toMatchObject({ due: 0, retentionSoFar: null, retentionAtMost: null });
    expect(renewalForecast([r({ closeDate: "2026-12-20" })], Q, TODAY)).toMatchObject({ retentionSoFar: null, retentionAtMost: 1 });
  });
});
