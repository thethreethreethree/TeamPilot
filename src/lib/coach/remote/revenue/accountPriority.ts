import { isChurnRisk } from "./churnRisk";
import { isTarget } from "./targetAccounts";
import type { HealthVerdict } from "./accountBrief";

/**
 * Which accounts to work first (gap C-ACCT-14; Gong "account and contact prioritization"). THE RULE, stated so a rep
 * can check it — points from flags the list already shows, each consumed from its own verdict (§2.2), never a model:
 *   · Churn risk (a customer whose newest brief reads At risk, isChurnRisk) ................ 3
 *   · Open deals at an account whose brief reads At risk or Watch .......................... 2
 *   · Disengaging (was engaged, now quiet; activity.disengaging) ............................ 2
 *   · Ready for a deal (isTarget) ........................................................... 2
 *   · Openings to sell more in its brief, when not already counted as ready for a deal ...... 1
 * Ties go to the larger open amount, then the name. Zero points = nothing asks for attention now. Pure.
 */
type A = {
  name: string;
  openDeals: number;
  openAmount: number;
  wonDeals: number;
  lastReplyAt?: string | null;
  activity?: { level: string; calls90?: number };
  health?: { verdict: string; expansion?: number | null } | null;
  disengaging?: { quietDays: number; callsBefore: number } | null;
};

export function accountPriority(a: A, now = Date.now()): { points: number; reasons: string[] } {
  const reasons: string[] = [];
  let points = 0;
  const add = (n: number, why: string) => {
    points += n;
    reasons.push(why);
  };
  const verdict = (a.health?.verdict ?? null) as HealthVerdict | null;
  if (isChurnRisk({ wonDeals: a.wonDeals, verdict })) add(3, "Customer at risk");
  if (a.openDeals > 0 && (verdict === "at_risk" || verdict === "watch")) add(2, `Open deals, health ${verdict === "at_risk" ? "at risk" : "on watch"}`);
  if (a.disengaging) add(2, `Quiet ${a.disengaging.quietDays} days after ${a.disengaging.callsBefore} calls`);
  const target = isTarget(a, now);
  if (target) add(2, "Ready for a deal");
  const openings = a.health?.expansion ?? 0;
  if (!target && openings > 0) add(1, `${openings} opening${openings === 1 ? "" : "s"} to sell more`);
  return { points, reasons };
}

/** The accounts in work-first order (a copy). Pure. */
export function byPriority<T extends A>(rows: T[], now = Date.now()): T[] {
  const p = new Map(rows.map((r) => [r, accountPriority(r, now).points]));
  return [...rows].sort((x, y) => p.get(y)! - p.get(x)! || y.openAmount - x.openAmount || x.name.localeCompare(y.name));
}

/**
 * C-ENG-25 (2026-12-26; Gong's Engage Accounts list "sort by score"): the accounts most engaged first, by the activity
 * score the list's Activity column shows (activity.ts: two-way calls over 90 days). An account with no score read sorts
 * last, below a real 0. Ties go to more two-way calls, then the name. A copy; pure.
 */
export function byActivity<T extends { name: string; activity?: { score?: number; calls90?: number } }>(rows: T[]): T[] {
  const s = (r: T) => (typeof r.activity?.score === "number" ? r.activity.score : -1);
  return [...rows].sort((x, y) => s(y) - s(x) || (y.activity?.calls90 ?? 0) - (x.activity?.calls90 ?? 0) || x.name.localeCompare(y.name));
}
