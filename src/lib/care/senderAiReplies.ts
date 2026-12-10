import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPaged, IN_CHUNK } from "@/lib/supabase/paginate";

/**
 * How many AI replies one email sender has had, across ALL their conversations, since `sinceIso` — the per-sender
 * flood guard's count (care inbound email). Stops counting once `cap` is reached: past it the guard trips, and the
 * exact number does not matter.
 *
 * WHY a helper (2026-12-10): the route read the sender's conversations unpaged (capped at 1000 by PostgREST) and put
 * every id into ONE count request. Measured on production, a request URL fails past ~390 uuids; the failed count read
 * as 0 and the guard let the AI keep replying — exactly for the sender with hundreds of threads it exists to stop.
 * Here the conversations are paged and counted IN_CHUNK at a time.
 *
 * Pinned to the tenant (company_id) as well as the customer: this runs with the service role.
 * Returns null when a read failed; the caller decides what a failed count means.
 */
export async function countSenderAiReplies(
  admin: SupabaseClient,
  companyId: string,
  customerId: string,
  sinceIso: string,
  cap: number,
): Promise<number | null> {
  let ids: string[];
  try {
    const rows = await fetchAllPaged<{ id: string }>(
      (from, to) => admin.from("support_conversations").select("id").eq("company_id", companyId).eq("customer_id", customerId).order("id").range(from, to),
      { label: "sender conversations" },
    );
    ids = rows.map((r) => String(r.id));
  } catch (e) {
    console.error(`[care] sender-flood guard: conversations read failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
  let total = 0;
  for (let i = 0; i < ids.length && total < cap; i += IN_CHUNK) {
    const { count, error } = await admin
      .from("support_messages")
      .select("id", { count: "exact", head: true })
      .in("conversation_id", ids.slice(i, i + IN_CHUNK))
      .eq("author_type", "ai")
      .gte("created_at", sinceIso);
    if (error) {
      console.error(`[care] sender-flood guard: reply count failed: ${error.message}`);
      return null;
    }
    total += count ?? 0;
  }
  return total;
}
