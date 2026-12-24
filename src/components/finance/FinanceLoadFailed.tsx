"use client";

import TopBar from "@/components/layout/TopBar";
import FinanceNav from "@/components/finance/FinanceNav";
import { NEW_TAB_TITLE, signInAgainLink } from "@/lib/http/signedOut";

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
export default function FinanceLoadFailed({ feature, framed = true, reason }: { feature: string; framed?: boolean; reason?: string | null }) {
  // A refusal the route explained (signed out, no access) is the reason shown. Signed out, the panel also offers Sign in
  // (or, owing the authenticator code, the code screen) beside Try again (supervisor rounds 7 and 17, 2026-12-24).
  const next = reason && typeof window !== "undefined" ? signInAgainLink(reason, window.location.pathname, window.location.search) : null;
  const card = (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <section className="glass-card p-6 text-center" role="alert">
        <h2 className="text-sm font-semibold text-primary mb-2">Couldn&apos;t load {feature}</h2>
        {/* Cause-neutral: the server may have answered with its own refusal, so "reaching the server" was not always true
            (supervisor 2026-12-24). */}
        <p className="text-xs text-muted">
          {reason ? reason : "Its data did not arrive, so nothing is shown instead of figures that could be wrong."}
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {next &&
            (framed ? (
              // The whole page is this card, so nothing typed is lost here: the sign-in comes back to this page itself.
              <a href={next.href} className="inline-block rounded-md border border-default px-3 py-1.5 text-xs text-primary hover:bg-surface">
                {next.label}
              </a>
            ) : (
              // Inside a page that may hold typing (Accounts Payable): a new tab, like SessionWatch's notice (round 15).
              <a
                href={next.href}
                target="_blank"
                rel="noopener"
                title={NEW_TAB_TITLE}
                className="inline-block rounded-md border border-default px-3 py-1.5 text-xs text-primary hover:bg-surface"
              >
                {next.label}
              </a>
            ))}
          {/* Always offered (supervisor round 17): after signing in elsewhere, or when the sign-in only could not be
              verified, Try again is the way back; the link alone left the card a dead end. */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-default px-3 py-1.5 text-xs text-primary hover:bg-surface"
          >
            Try again
          </button>
        </div>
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
