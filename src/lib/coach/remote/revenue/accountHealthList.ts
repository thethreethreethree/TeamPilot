import type { SupabaseClient } from "@supabase/supabase-js";
import { newestPerAccount, type AccountBriefRow } from "../pulseAccounts";
import { accountHealth, basisSessions, expansionAsked, expansionSignals, type HealthVerdict, type Signal } from "./accountBrief";
import { briefVerdicts } from "./briefAccess";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * Health for the Accounts list (Gong gap C-ACCT-06): each account's NEWEST stored brief, read through the caller's client
 * (account_briefs' RLS, 0411), kept only when briefVerdicts says this reader may see it — the same verdict the account
 * panel and Pulse consume (§2.2). If the newest brief isn't theirs, the account shows no health, never an older one.
 * The verdict is accountHealth()'s rule over the brief's cited signals; a brief written before health existed gives none.
 * Throws on a failed read — the route says health couldn't be read rather than showing every account as unassessed.
 */
/** C-ACCT-09: `expansion` is how many cited openings the brief found; null when that brief was never asked (v1). */
export type ListHealth = { verdict: HealthVerdict; at: string; expansion: number | null };

export async function accountHealthFor(db: SupabaseClient, admin: SupabaseClient, viewerId: string, accountIds: string[]): Promise<Map<string, ListHealth>> {
  const rows: AccountBriefRow[] = [];
  for (let i = 0; i < accountIds.length; i += 150) {
    // Paged by the unique id: an account keeps every brief it ever had, so 150 accounts can pass PostgREST's 1000.
    const { data, error } = await fetchAllPagedResult<{ id: number; account_id: string; basis: string; created_at: string; signals: unknown }>(
      (from, to) => db.from("account_briefs").select("id, account_id, basis, created_at, signals:brief->signals").in("account_id", accountIds.slice(i, i + 150)).order("id").range(from, to),
      { label: "account briefs" },
    );
    if (error) throw new Error(`account briefs read failed: ${error.message}`);
    for (const r of data ?? []) {
      rows.push({ id: r.id, account_id: String(r.account_id), basis: String(r.basis), created_at: String(r.created_at), brief: { signals: r.signals ?? undefined } });
    }
  }
  const newest = newestPerAccount(rows);
  const verdicts = await briefVerdicts(db, admin, viewerId, newest.map((r) => basisSessions(r.basis)));
  const out = new Map<string, ListHealth>();
  newest.forEach((r, i) => {
    if (verdicts[i] !== true) return;
    const signals = (r.brief as { signals?: unknown }).signals;
    const h = accountHealth({ signals: Array.isArray(signals) ? (signals as Signal[]) : undefined });
    const sigs = { signals: Array.isArray(signals) ? (signals as Signal[]) : undefined };
    if (h) out.set(String(r.account_id), { verdict: h.verdict, at: r.created_at, expansion: expansionAsked(r.basis) ? expansionSignals(sigs).length : null });
  });
  return out;
}
