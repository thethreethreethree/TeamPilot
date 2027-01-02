import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { ProspectRow } from "../prospects";
import type { AgentRow } from "../engage/agents";
import { disengaging, type Disengaging } from "./activity";

/**
 * Agents on an account turning Disengaging (Gong gap C-AI-60, always-on agents evaluating accounts; 2027-01-02).
 *
 * The verdict is the accounts list's own (activity.ts `disengaging`), consumed, never re-derived (CLAUDE.md §2.2): the
 * same two-way calls (rss_account_activity_calls, which since 0626 still counts an erased call) and the same latest
 * logged customer reply across the account's deals. Agents act on deals, so an account acts through ONE of its deals
 * (accountActingDeal): the open deal with the most at stake, or, for a customer with nothing open, its latest won deal.
 * Once per agent and quiet spell: the fire key carries the account's last contact, so new contact then a new quiet spell
 * is a new turn, and a retry the same night reuses the key (the claim keeps it from acting twice).
 */
export const accountQuietFireKey = (accountId: string, lastContact: string) => `acctquiet:${accountId}:${lastContact}`;

const newest = (xs: Array<string | null | undefined>) =>
  xs.filter((x): x is string => !!x && Number.isFinite(Date.parse(x))).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;

/**
 * The deal an account's agent acts on: the open deal with the largest amount (no amount counts as 0), then the newest,
 * then the lowest id; with none open, the won deal closed last (or added last when no close time is kept). null when the
 * account has neither, which `disengaging` never judges anyway. Pure.
 */
export function accountActingDeal(deals: ProspectRow[]): ProspectRow | null {
  const byId = (a: ProspectRow, b: ProspectRow) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const open = deals.filter((d) => d.status === "open");
  if (open.length) {
    return [...open].sort((a, b) => Number(b.amount ?? 0) - Number(a.amount ?? 0) || Date.parse(b.createdAt) - Date.parse(a.createdAt) || byId(a, b))[0]!;
  }
  const won = deals.filter((d) => d.status === "won");
  if (!won.length) return null;
  const at = (d: ProspectRow) => Date.parse(d.closedAt ?? d.createdAt) || 0;
  return [...won].sort((a, b) => at(b) - at(a) || byId(a, b))[0]!;
}

export type AccountQuiet = { accountId: string; deal: ProspectRow; lastContact: string; verdict: Disengaging };

/**
 * Every account of these deals that `disengaging` judges Disengaging today, with the deal it acts through and its last
 * contact (the newest two-way call or logged reply). `callsOf`: each account's two-way call times (readAccountCalls). Pure.
 */
export function quietAccounts(deals: ProspectRow[], callsOf: ReadonlyMap<string, string[]>, todayIso: string): AccountQuiet[] {
  const byAccount = new Map<string, ProspectRow[]>();
  for (const d of deals) {
    if (!d.accountId) continue;
    const g = byAccount.get(d.accountId);
    if (g) g.push(d);
    else byAccount.set(d.accountId, [d]);
  }
  const out: AccountQuiet[] = [];
  for (const [accountId, mine] of byAccount) {
    const calls = callsOf.get(accountId) ?? [];
    const lastReply = newest(mine.map((d) => d.lastReplyAt));
    const verdict = disengaging(
      { twoWayCallsIso: calls, lastReplyAt: lastReply, openDeals: mine.filter((d) => d.status === "open").length, wonDeals: mine.filter((d) => d.status === "won").length },
      todayIso,
    );
    if (!verdict) continue;
    const deal = accountActingDeal(mine);
    const lastContact = newest([...calls, lastReply]);
    if (!deal || !lastContact) continue;
    out.push({ accountId, deal, lastContact, verdict });
  }
  return out;
}

/** Which account-Disengaging agents fire on which accounts today, leaving out fires already claimed. Pure. */
export function accountQuietFires(agents: AgentRow[], quiet: AccountQuiet[], fired: ReadonlySet<string>): Array<{ agent: AgentRow; prospectId: string; fireKey: string }> {
  const out: Array<{ agent: AgentRow; prospectId: string; fireKey: string }> = [];
  for (const a of agents) {
    if (a.trigger.kind !== "account_disengaging") continue;
    for (const q of quiet) {
      const fireKey = accountQuietFireKey(q.accountId, q.lastContact);
      if (!fired.has(`${a.id}|${fireKey}`)) out.push({ agent: a, prospectId: q.deal.id, fireKey });
    }
  }
  return out;
}

/**
 * Each account's two-way call times in the last year, the accounts list's read (rss_account_activity_calls), in chunks
 * of 150 and paged by (account, session). The account ids come from one company's own deals (listProspects with its
 * companyId), so the service role reads only that company's accounts. null is a failed read, never "no calls".
 */
export async function readAccountCalls(admin: SupabaseClient, accountIds: string[]): Promise<Map<string, string[]> | null> {
  const callsOf = new Map<string, string[]>();
  const ids = [...new Set(accountIds)];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    const { data, error } = await fetchAllPagedResult<{ account_id: string; session_id: string; call_at: string }>(
      (from, to) => admin.rpc("rss_account_activity_calls", { p_accounts: chunk }).order("account_id").order("session_id").range(from, to),
      { label: "account activity", maxRows: 200_000 },
    );
    if (error) {
      console.error(`[revenue-daily] account activity read failed: ${error.message}`);
      return null;
    }
    for (const x of data ?? []) callsOf.set(String(x.account_id), [...(callsOf.get(String(x.account_id)) ?? []), String(x.call_at)]);
  }
  return callsOf;
}
