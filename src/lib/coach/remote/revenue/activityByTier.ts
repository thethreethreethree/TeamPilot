import type { ActivityKind } from "./dealActivity";

/**
 * C-DASH-16 (Gong "Activity by account — Tier 1: Emails, Calls, Meetings"): how much the team is doing with its largest
 * accounts against its smallest, over the last TIER_DAYS days. Pure.
 *
 * Tiers are not a field anyone keeps here, so they are derived and said so: an account's size is its deal value in
 * view (won plus open amounts). Accounts with any value are ranked and cut into thirds — Tier 1 the largest third — and
 * an account with no value on its deals is Tier 3 whatever its rank, so a blank amount never makes an account look big.
 * Emails and messages count together, as the deal board's dots do.
 */
export const TIER_DAYS = 90;
export type Tier = 1 | 2 | 3;
export type TierRow = { tier: Tier; accounts: number; quiet: number; calls: number; emails: number; meetings: number };
export type TierDeal = { id: string; accountId: string | null | undefined; status: "open" | "won" | "lost"; amount: number | null };

export function accountTiers(deals: TierDeal[]): Map<string, Tier> {
  const value = new Map<string, number>();
  for (const d of deals) {
    if (!d.accountId) continue;
    const v = d.status !== "lost" && d.amount !== null && Number.isFinite(d.amount) && d.amount > 0 ? d.amount : 0;
    value.set(d.accountId, (value.get(d.accountId) ?? 0) + v);
  }
  const ranked = [...value.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const third = Math.ceil(ranked.length / 3);
  const out = new Map<string, Tier>();
  ranked.forEach(([id], i) => out.set(id, i < third ? 1 : i < third * 2 ? 2 : 3));
  for (const [id, v] of value) if (v <= 0) out.set(id, 3);
  return out;
}

const SLOT: Record<ActivityKind, "emails" | "meetings"> = { email_sent: "emails", email_received: "emails", message_sent: "emails", message_received: "emails", meeting_held: "meetings" };

export function activityByTier(
  deals: TierDeal[],
  calls: Array<{ prospectId: string; startedAt: string }>,
  logged: Array<{ prospectId: string; kind: ActivityKind; occurredAt: string }>,
  now: number,
): TierRow[] {
  const tiers = accountTiers(deals);
  const accountOf = new Map(deals.filter((d) => d.accountId).map((d) => [d.id, d.accountId as string]));
  const since = now - TIER_DAYS * 86_400_000;
  const rows: TierRow[] = ([1, 2, 3] as Tier[]).map((tier) => ({ tier, accounts: 0, quiet: 0, calls: 0, emails: 0, meetings: 0 }));
  for (const t of tiers.values()) rows[t - 1]!.accounts += 1;
  const touched = new Set<string>();
  const add = (pid: string, at: string, slot: "calls" | "emails" | "meetings") => {
    const acc = accountOf.get(pid);
    const ms = Date.parse(at);
    if (!acc || !Number.isFinite(ms) || ms < since || ms > now) return;
    rows[tiers.get(acc)! - 1]![slot] += 1;
    touched.add(acc);
  };
  for (const c of calls) add(c.prospectId, c.startedAt, "calls");
  for (const l of logged) if (SLOT[l.kind]) add(l.prospectId, l.occurredAt, SLOT[l.kind]);
  for (const [acc, t] of tiers) if (!touched.has(acc)) rows[t - 1]!.quiet += 1;
  return rows;
}

/** Per account in a tier, to one decimal — tiers differ in size, so totals alone mislead. */
export const perAccount = (n: number, accounts: number): number => (accounts > 0 ? Math.round((n / accounts) * 10) / 10 : 0);
