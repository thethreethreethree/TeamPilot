/**
 * Whether an account has churned — the ONE rule (CLAUDE.md §2.2), read by the accounts list's Churned filter
 * (accountSegments) and by Why customers churned (churnReasons). Before 2026-12-21 the two disagreed: the panel counted
 * any account with any lost renewal, so a customer that lost a renewal, then renewed and has an open deal, was counted
 * churned there and not on the list beside it.
 *
 * Churned: no open deal, and its most recently added renewal deal was lost. Returns that renewal (its close is when the
 * account churned), or null when the account has not churned. Pure.
 */
export type ChurnDeal = { id: string; status: string; createdAt: string; renewal: boolean };
export function churnedRenewal<D extends ChurnDeal>(deals: D[]): D | null {
  if (deals.some((d) => d.status === "open")) return null;
  const newest = deals.filter((d) => d.renewal).sort((x, y) => y.createdAt.localeCompare(x.createdAt) || y.id.localeCompare(x.id))[0];
  return newest?.status === "lost" ? newest : null;
}
