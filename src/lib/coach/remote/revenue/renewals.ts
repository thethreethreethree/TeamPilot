import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProspectRow } from "../prospects";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";

/**
 * Renewal alerts (0479; Gong gap C-ACCT-08). THE RULE, stated so it can be checked:
 *   · a renewal is an OPEN deal whose deal type (0476) is "renewal";
 *   · its renewal date is the deal's expected close date (0320) — no second date to keep in step;
 *   · it is due when that date is today or up to RENEWAL_ALERT_DAYS ahead (the company's own day, as the nightly job
 *     dates everything). A date already past is not "due" — it is overdue, and the board's past-close-date warning
 *     already says so.
 * The owners (the rep, plus anyone holding a split of the deal) are told once per deal and close date; moving the date
 * tells them again for the new one. Nothing is drafted or sent here: the email is drafted on the deal when the rep asks.
 */
export const RENEWAL_ALERT_DAYS = 30;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type RenewalDeal = Pick<ProspectRow, "id" | "repId" | "status" | "closeDate" | "dealType" | "split">;

/** The renewals due on `day`, oldest close date first. Pure. */
export function renewalsDue<T extends RenewalDeal>(deals: T[], day: string, windowDays = RENEWAL_ALERT_DAYS): T[] {
  const last = addDays(day, windowDays);
  return deals
    .filter((d) => d.status === "open" && d.dealType === "renewal" && !!d.closeDate && /^\d{4}-\d{2}-\d{2}$/.test(d.closeDate) && d.closeDate >= day && d.closeDate <= last)
    .sort((a, b) => (a.closeDate! < b.closeDate! ? -1 : a.closeDate! > b.closeDate! ? 1 : a.id < b.id ? -1 : 1));
}

/** Who owns a deal: its rep and everyone with a split share of it. Pure. */
export function renewalOwners(d: Pick<ProspectRow, "repId" | "split">): string[] {
  return [...new Set([String(d.repId), ...(d.split ?? []).filter((s) => s.pct > 0).map((s) => String(s.userId))])].sort();
}

/**
 * Tells each active owner of each due renewal, once per deal and close date (the 0479 index refuses a repeat: 23505 is
 * "already told"). Service role, pinned to the company. Returns how many were told, or null when the people read
 * failed. A single failed insert is logged and the rest still go.
 */
export async function sendRenewalAlerts(admin: SupabaseClient, companyId: string, deals: RenewalDeal[], day: string): Promise<number | null> {
  const due = renewalsDue(deals, day);
  if (!due.length) return 0;
  const owners = [...new Set(due.flatMap(renewalOwners))];
  const { data: people, error } = await fetchAllPagedInResult<{ id: string; status: string | null }>(owners, (k, f, t) => admin.from("profiles").select("id, status").eq("company_id", companyId).in("id", k).order("id").range(f, t), { label: "revenue alert people" });
  if (error) {
    console.error(`[renewals] people read failed company=${companyId}: ${error.message}`);
    return null;
  }
  const active = new Set(((people ?? []) as Array<{ id: string; status: string | null }>).filter((p) => p.status !== "removed").map((p) => String(p.id)));
  let told = 0;
  for (const d of due) {
    for (const userId of renewalOwners(d)) {
      if (!active.has(userId)) continue;
      const { error: nErr } = await admin.from("manager_notifications").insert({ company_id: companyId, recipient_id: userId, agent_id: userId, type: "renewal_due", payload: { deal_id: d.id, close_date: d.closeDate } });
      if (!nErr) told += 1;
      else if (nErr.code !== "23505") console.error(`[renewals] alert failed company=${companyId} deal=${d.id}: ${nErr.message}`);
    }
  }
  return told;
}

/**
 * The question asked of the deal's recent calls to draft the renewal email. Who writes to whom is anchored (A39): the
 * rep writes TO the customer. Only what was said may be used — never an invented price, date, discount or promise.
 */
export function renewalQuestion(p: { contactName: string | null; closeDate: string | null }): string {
  const to = p.contactName ? p.contactName : "the customer";
  return [
    `Write a renewal email.`,
    `You are writing AS the rep (the person who sends and signs it) TO ${to}, the customer on these calls — never to the rep.`,
    `Their current agreement comes up for renewal${p.closeDate ? ` on ${p.closeDate}` : " soon"}. The email opens the renewal conversation and asks for a short call to plan it.`,
    `Use only what was said on these calls: results or value the customer described in their own words, open concerns, and anything agreed. If the calls hold none of that, keep the email short and say only that the renewal is coming up.`,
    `Never invent a price, discount, date, name, result or promise.`,
    `Under 150 words. Reply with the email text only — no subject line, no notes to me. Cite the lines you used as usual.`,
  ].join("\n");
}
