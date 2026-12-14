import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * Who among these contacts asked not to be contacted: an 'opted_out' on ANY of their enrolments (plan E2), or the
 * do-not-contact flag on the contact itself standing at on (0465, C-ENG-23 — the latest flag event wins; clearing it
 * never clears a flow's opt-out). One rule for
 * every path that enrols someone — the enrol route and the agent's add_to_flow (0432). Read with the service role,
 * pinned to the company: the opt-out may sit on another rep's enrolment the caller can't see, and must still be honoured.
 * "failed" when any read fails: the caller must then enrol nobody, never assume "no opt-outs". Every read is paged and its
 * id list sliced (review 2026-12-14): a 1000-row cap returned "failed" for any team past about 1000 enrolments, so the
 * Engage screen could no longer tell who asked not to be contacted, and a list past ~400 ids broke the request URL.
 */
export async function optedOutContacts(admin: SupabaseClient, companyId: string, contactIds: string[]): Promise<Set<string> | "failed"> {
  const out = new Set<string>();
  const ids = [...new Set(contactIds)];
  if (!ids.length) return out;
  try {
    // 0465: the contact's own flag, newest first per contact; the first row met per contact is its standing. Each row
    // belongs to one contact, so the per-chunk order keeps "newest first" within every contact.
    const flags = await fetchAllPagedIn<{ contact_id: string; value: { on?: unknown } | null }>(
      ids,
      (chunk, from, to) => admin.from("contact_events").select("contact_id, value").eq("company_id", companyId).eq("kind", "do_not_contact").in("contact_id", chunk).order("id", { ascending: false }).range(from, to),
      { label: "opt-out flags" },
    );
    const seen = new Set<string>();
    for (const f of flags) {
      const c = String(f.contact_id);
      if (seen.has(c)) continue;
      seen.add(c);
      if (f.value?.on === true) out.add(c);
    }
    const ens = await fetchAllPagedIn<{ id: string; contact_id: string }>(
      ids,
      (chunk, from, to) => admin.from("engage_enrolments").select("id, contact_id").eq("company_id", companyId).in("contact_id", chunk).order("id").range(from, to),
      { label: "opt-out enrolments" },
    );
    const byId = new Map(ens.map((e) => [String(e.id), String(e.contact_id)]));
    if (!byId.size) return out;
    const acts = await fetchAllPagedIn<{ id: number; enrolment_id: string }>(
      [...byId.keys()],
      (chunk, from, to) => admin.from("engage_activities").select("id, enrolment_id").eq("company_id", companyId).in("enrolment_id", chunk).eq("action", "opted_out").order("id").range(from, to),
      { label: "opt-out activities" },
    );
    for (const a of acts) {
      const c = byId.get(String(a.enrolment_id));
      if (c) out.add(c);
    }
    return out;
  } catch {
    return "failed";
  }
}
