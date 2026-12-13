/**
 * Accounts ready for a deal (Gong gap C-ENG-29, "target accounts from buying signals"). THE RULE, stated so it can be
 * checked — from the team's own record only, no outside data bought or guessed:
 *   · the account has no open deal (one already being worked is not a target);
 *   · its newest brief does not read At risk (that is a churn conversation, C-ACCT-07, not a new deal);
 *   · and at least one live signal: the newest account brief cites an opening to sell more (C-ACCT-09), a customer
 *     replied or met within the last 30 days (E36, the same lastReplyAt the list shows), or calls in the last 90 days
 *     read Medium or High activity (0375).
 * "Bought before" is said alongside a live signal, never counted as one: a past win alone is not a buying signal.
 */
export const REPLY_DAYS = 30;
const DAY_MS = 86_400_000;

type A = {
  openDeals: number;
  wonDeals?: number;
  lastReplyAt?: string | null;
  activity?: { level: string; calls90?: number };
  health?: { verdict: string; expansion?: number | null } | null;
};

/** The live signals, in words; empty when the account is not a target. Pure. */
export function targetReasons(a: A, now = Date.now()): string[] {
  if (a.openDeals > 0 || a.health?.verdict === "at_risk") return [];
  const out: string[] = [];
  const openings = a.health?.expansion ?? 0;
  if (openings > 0) out.push(`${openings} opening${openings === 1 ? "" : "s"} to sell more in its brief`);
  if (a.lastReplyAt) {
    const days = Math.floor((now - Date.parse(a.lastReplyAt)) / DAY_MS);
    if (days >= 0 && days <= REPLY_DAYS) out.push(days === 0 ? "Replied today" : `Replied ${days} day${days === 1 ? "" : "s"} ago`);
  }
  if (a.activity && (a.activity.level === "high" || a.activity.level === "medium")) {
    const n = a.activity.calls90;
    out.push(`${a.activity.level === "high" ? "High" : "Medium"} call activity${n === undefined ? "" : ` (${n} call${n === 1 ? "" : "s"} in 90 days)`}`);
  }
  if (out.length && (a.wonDeals ?? 0) > 0) out.push("Bought before");
  return out;
}

export const isTarget = (a: A, now = Date.now()): boolean => targetReasons(a, now).length > 0;
