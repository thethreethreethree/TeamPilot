import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Who among these contacts asked not to be contacted (an 'opted_out' on ANY of their enrolments, plan E2). One rule for
 * every path that enrols someone — the enrol route and the agent's add_to_flow (0432). Read with the service role,
 * pinned to the company: the opt-out may sit on another rep's enrolment the caller can't see, and must still be honoured.
 * "failed" when either read fails, or returns a full page (MAX rows — the server caps at 1000, so more may exist and an
 * opt-out could be among those not returned): the caller must then enrol nobody, never assume "no opt-outs".
 */
const MAX = 1000;
export async function optedOutContacts(admin: SupabaseClient, companyId: string, contactIds: string[]): Promise<Set<string> | "failed"> {
  const out = new Set<string>();
  if (!contactIds.length) return out;
  const { data: ens, error } = await admin.from("engage_enrolments").select("id, contact_id").eq("company_id", companyId).in("contact_id", contactIds).limit(MAX);
  if (error || (ens ?? []).length >= MAX) return "failed";
  const byId = new Map(((ens ?? []) as Array<{ id: string; contact_id: string }>).map((e) => [String(e.id), String(e.contact_id)]));
  if (!byId.size) return out;
  const { data: acts, error: aErr } = await admin.from("engage_activities").select("enrolment_id").eq("company_id", companyId).in("enrolment_id", [...byId.keys()]).eq("action", "opted_out").limit(MAX);
  if (aErr || (acts ?? []).length >= MAX) return "failed";
  for (const a of (acts ?? []) as Array<{ enrolment_id: string }>) {
    const c = byId.get(String(a.enrolment_id));
    if (c) out.add(c);
  }
  return out;
}
