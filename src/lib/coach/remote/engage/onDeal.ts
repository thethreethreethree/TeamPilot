import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Engage E38: a contact goes into a flow on a deal only while they're ON that deal — the latest deal_contacts row for
 * the pair (deal_contacts_current) with any role but "removed". The deal panel only ever offered those people, and the
 * agent's add_to_flow reads the same rule (0432); this makes the app route and the public API (F24.7, "a deal's
 * contact") hold it too, so a script can't start outreach to someone taken off the deal or never on it.
 *
 * Read with the service role pinned to the company, like optedOutContacts: both enrol paths already hold a company
 * and a deal they've checked. "failed" when the read fails — the caller must then enrol nobody.
 */
export async function isOnDeal(admin: SupabaseClient, companyId: string, dealId: string, contactId: string): Promise<boolean | "failed"> {
  const { data, error } = await admin
    .from("deal_contacts_current")
    .select("role")
    .eq("company_id", companyId)
    .eq("prospect_id", dealId)
    .eq("contact_id", contactId)
    .maybeSingle();
  if (error) return "failed";
  return !!data && (data as { role: string }).role !== "removed";
}
