import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { basisSessions, SIGNAL_KINDS, type Signal, type SignalKind } from "./accountBrief";
import { briefVerdicts } from "./briefAccess";

/**
 * Why customers churned (Gong gap C-CS-11, churn root-cause analysis). THE RULE, stated so it can be checked:
 *   · a churned customer is an account with a LOST renewal deal (0476 type); it churned when that deal closed (the
 *     newest such close, when there are several);
 *   · its reasons are the RISK signals in the last account brief written on or before it churned — signals the brief
 *     already cites from calls (C-ACCT-06). Nothing new is asked of the AI, and no reason is guessed;
 *   · each kind counts once per account; a churned customer with no such brief, or one this reader may not see (the
 *     brief read rule, briefVerdicts), is counted apart as "no brief to read", never as "no reason";
 *   · shares are shown only from MIN_WITH_BRIEF churned customers with a brief; below that, counts only.
 */
export const MIN_WITH_BRIEF = 5;
export const RISK_KINDS: SignalKind[] = SIGNAL_KINDS.filter((k) => k !== "expansion");

type Deal = { accountId?: string | null; status: string; dealType?: string | null; closedAt?: string | null };
export type ChurnReasons = { churned: number; withBrief: number; noBrief: number; kinds: Array<{ kind: SignalKind; accounts: number }>; showShares: boolean };

/** Churned accounts and when each churned (null = the close time isn't known: any brief counts). Pure. */
export function churnedAccounts(deals: Deal[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const d of deals) {
    if (d.status !== "lost" || d.dealType !== "renewal" || !d.accountId) continue;
    const had = out.get(d.accountId);
    const at = d.closedAt ?? null;
    if (!out.has(d.accountId) || (at !== null && (had === null || had === undefined || at > had))) out.set(d.accountId, at);
  }
  return out;
}

/** The kinds counted across churned accounts, most first. `briefs` holds each account's chosen brief signals, or null. Pure. */
export function churnReasons(churned: string[], briefs: Map<string, Signal[] | null>): ChurnReasons {
  const counts = new Map<SignalKind, number>();
  let withBrief = 0;
  for (const a of churned) {
    const s = briefs.get(a);
    if (!s) continue;
    withBrief += 1;
    for (const k of new Set(s.filter((x) => x.direction === "risk" && RISK_KINDS.includes(x.kind)).map((x) => x.kind))) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const kinds = [...counts].map(([kind, accounts]) => ({ kind, accounts })).sort((a, b) => b.accounts - a.accounts || a.kind.localeCompare(b.kind));
  return { churned: churned.length, withBrief, noBrief: churned.length - withBrief, kinds, showShares: withBrief >= MIN_WITH_BRIEF };
}

/**
 * Reads, for each churned account, its last brief on or before it churned — through the CALLER's client (account_briefs'
 * RLS), kept only when briefVerdicts says this reader may see it. Throws on a failed read.
 */
export async function churnReasonsFor(db: SupabaseClient, admin: SupabaseClient, viewerId: string, deals: Deal[]): Promise<ChurnReasons> {
  const churned = churnedAccounts(deals);
  const ids = [...churned.keys()];
  const chosen = new Map<string, { basis: string; signals: unknown }>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await fetchAllPagedResult<{ id: number; account_id: string; basis: string; created_at: string; signals: unknown }>(
      (from, to) => db.from("account_briefs").select("id, account_id, basis, created_at, signals:brief->signals").in("account_id", ids.slice(i, i + 150)).order("id").range(from, to),
      { label: "account briefs (churn)" },
    );
    if (error) throw new Error(`account briefs read failed: ${error.message}`);
    const best = new Map<string, { id: number; basis: string; signals: unknown }>();
    for (const r of data ?? []) {
      const a = String(r.account_id);
      const at = churned.get(a);
      if (at && String(r.created_at) > at) continue; // written after it churned: not the reading it churned on
      const cur = best.get(a);
      if (!cur || Number(r.id) > cur.id) best.set(a, { id: Number(r.id), basis: String(r.basis), signals: r.signals });
    }
    for (const [a, b] of best) chosen.set(a, b);
  }
  const list = [...chosen.entries()];
  const verdicts = await briefVerdicts(db, admin, viewerId, list.map(([, b]) => basisSessions(b.basis)));
  const briefs = new Map<string, Signal[] | null>();
  list.forEach(([a, b], i) => briefs.set(a, verdicts[i] === true && Array.isArray(b.signals) ? (b.signals as Signal[]) : null));
  return churnReasons(ids, briefs);
}
