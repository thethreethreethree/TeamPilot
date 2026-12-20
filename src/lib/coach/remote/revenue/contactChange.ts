import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * A contact on a deal changed (0487; Gong gaps C-DEAL-54 "contact role-change reminder", C-DEAL-27 "champion left the
 * company"). THE RULE, stated so it can be checked:
 *   · a title change is a new title that differs from the one before (case and edge spaces ignored); a first title, or
 *     the same one again, is not a change;
 *   · leaving is a move off an account the contact was on — to another account, or to none; a first account is not;
 *   · who is told: the rep of each OPEN deal the contact is on (deal_contacts, not removed), except whoever made the
 *     change; for leaving, only deals at the account the contact left — a deal elsewhere is not affected;
 *   · a champion leaving is said as such, because that is the warning that matters most.
 * Nothing is enriched from outside: the change is one a person or the API recorded. Pure, except the sender.
 */
export type Change = "title" | "left";

const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");

/** The change an event makes, from the value before it to the new one; null when it is not a change. */
export function contactChange(kind: string, before: unknown, after: unknown): Change | null {
  if (kind === "title") {
    const was = norm((before as { text?: unknown } | null)?.text);
    const now = norm((after as { text?: unknown } | null)?.text);
    return was && was !== now ? "title" : null;
  }
  if (kind === "account") {
    const was = (before as { account_id?: unknown } | null)?.account_id;
    const now = (after as { account_id?: unknown } | null)?.account_id;
    return typeof was === "string" && was && was !== now ? "left" : null;
  }
  return null;
}

export type Tell = { recipient: string; dealId: string; champion: boolean };

export function whoToTell(
  change: Change,
  links: Array<{ prospectId: string; role: string }>,
  deals: Array<{ id: string; status: string; repId: string; accountId: string | null }>,
  leftAccount: string | null,
  actor: string,
): Tell[] {
  const role = new Map(links.filter((l) => l.role !== "removed").map((l) => [l.prospectId, l.role]));
  return deals
    .filter((d) => d.status === "open" && role.has(d.id) && d.repId !== actor && (change === "title" || (leftAccount !== null && d.accountId === leftAccount)))
    .map((d) => ({ recipient: d.repId, dealId: d.id, champion: role.get(d.id) === "champion" }))
    .sort((a, b) => (a.dealId < b.dealId ? -1 : a.dealId > b.dealId ? 1 : 0));
}

/**
 * Tell the reps (service role, pinned to the company). Called after the change was saved through the caller's own
 * client, so the contact is one they may see. Returns how many were told, or null when a read failed. Never throws.
 */
export async function sendContactChangeAlerts(
  admin: SupabaseClient,
  e: { companyId: string; contactId: string; eventId: string; change: Change; leftAccount: string | null; actor: string },
): Promise<number | null> {
  try {
    // Every deal the contact is on, paged (review 2026-12-20): an unordered 500 left the reps of the other deals untold.
    const { data: links, error } = await fetchAllPagedResult<{ prospect_id: string; role: string }>(
      (from, to) => admin.from("deal_contacts_current").select("prospect_id, role").eq("company_id", e.companyId).eq("contact_id", e.contactId).order("prospect_id").range(from, to),
      { label: "contact change links", maxRows: 50_000 },
    );
    if (error) throw new Error(`links: ${error.message}`);
    const ls = ((links ?? []) as Array<{ prospect_id: string; role: string }>).map((l) => ({ prospectId: String(l.prospect_id), role: String(l.role) }));
    if (!ls.length) return 0;
    const { data: ds, error: dErr } = await fetchAllPagedInResult<{ id: string; status: string; rep_id: string; account_id: string | null }>(
      ls.map((l) => l.prospectId),
      (k, f, t) => admin.from("remote_prospects_current").select("id, status, rep_id, account_id").eq("company_id", e.companyId).in("id", k).order("id").range(f, t),
      { label: "contact change deals" },
    );
    if (dErr) throw new Error(`deals: ${dErr.message}`);
    const deals = ((ds ?? []) as Array<{ id: string; status: string; rep_id: string; account_id: string | null }>).map((d) => ({ id: String(d.id), status: d.status, repId: String(d.rep_id), accountId: d.account_id ? String(d.account_id) : null }));
    const tell = whoToTell(e.change, ls, deals, e.leftAccount, e.actor);
    if (!tell.length) return 0;
    const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; status: string | null }>(
      [...new Set(tell.map((t) => t.recipient))],
      (k, f, t) => admin.from("profiles").select("id, status").eq("company_id", e.companyId).in("id", k).order("id").range(f, t),
      { label: "contact change people" },
    );
    if (pErr) throw new Error(`people: ${pErr.message}`);
    const active = new Set(((people ?? []) as Array<{ id: string; status: string | null }>).filter((p) => p.status !== "removed").map((p) => String(p.id)));
    let told = 0;
    for (const t of tell) {
      if (!active.has(t.recipient)) continue;
      const { error: nErr } = await admin.from("manager_notifications").insert({
        company_id: e.companyId, recipient_id: t.recipient, agent_id: t.recipient, type: "contact_changed",
        payload: { deal_id: t.dealId, contact_id: e.contactId, event_id: e.eventId, change: e.change, champion: t.champion },
      });
      if (!nErr) told += 1;
      else if (nErr.code !== "23505") console.error(`[contact-change] alert failed company=${e.companyId} deal=${t.dealId}: ${nErr.message}`);
    }
    return told;
  } catch (err) {
    console.error(`[contact-change] failed contact=${e.contactId}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
