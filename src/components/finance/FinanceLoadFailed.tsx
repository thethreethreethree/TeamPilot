"use client";

import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";

/**
 * Shown on a finance sub-page when its data FAILED TO LOAD — a network error or a server error.
 *
 * Split from FinanceNotSetUp (2026-11-23). Fifteen sub-pages rendered "Finance isn't set up yet — initialize the Chart
 * of Accounts" from `load().catch(...)`, i.e. on any failed load; none of them checks for an empty Chart of Accounts, so
 * an admin was told to initialize finance they had already set up. A failed load is a different fact with a different
 * next action: try again.
 *
 * It draws the page frame itself (supervisor 2026-12-24): the pages return it alone, so a failed first load left a phone
 * user with no menu, no Finance tabs and "Refresh the page" on a home-screen app that has no refresh button. Try again
 * is a button now. A page that already draws its frame around it (Accounts Payable) passes framed={false}.
 */
export default function FinanceLoadFailed({ feature, framed = true }: { feature: string; framed?: boolean }) {
  const card = (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <section className="glass-card p-6 text-center" role="alert">
        <h2 className="text-sm font-semibold text-primary mb-2">Couldn&apos;t load {feature}</h2>
        {/* Cause-neutral: the server may have answered with its own refusal, so "reaching the server" was not always true
            (supervisor 2026-12-24). */}
        <p className="text-xs text-muted">Its data did not arrive, so nothing is shown instead of figures that could be wrong.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-3 rounded-md border border-default px-3 py-1.5 text-xs text-primary hover:bg-surface"
        >
          Try again
        </button>
      </section>
    </div>
  );
  if (!framed) return card;
  return (
    <div className="min-h-screen bg-base">
      <TopBar title={feature} />
      <FinanceNav />
      {card}
    </div>
  );
}
