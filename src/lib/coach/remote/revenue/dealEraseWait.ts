import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * For 15 minutes after one of a deal's calls is erased (§3.1.1), nothing read from the deal's calls is stored: a deal
 * brief, the AI Deal Reviewer's suggestions or AI deal fields (0618's rss_deal_call_erased_within). Asked before the AI
 * runs, so a person is told when to come back instead of paying for an answer the database then refuses (supervisor
 * round 72). Mirrors the guard term for term (CLAUDE.md §2.2): every call linked to the deal, erased_at inside the window.
 */
export const DEAL_ERASE_WINDOW_MS = 15 * 60_000;

/** Said when a deal's call was erased inside the window. */
export const DEAL_JUST_ERASED_LINE = "One of this deal's calls was erased at a customer's request in the last 15 minutes. Nothing read from this deal's calls is saved until 15 minutes after that, so try again then.";

/** True inside the window, false outside it, null when the read failed. */
export async function dealCallJustErased(admin: SupabaseClient, prospectId: string): Promise<boolean | null> {
  const { data: links, error } = await fetchAllPagedResult<{ session_id: string }>(
    (f, t) => admin.from("remote_prospect_calls").select("session_id").eq("prospect_id", prospectId).order("session_id").range(f, t),
    { label: "deal calls for the erase window", maxRows: 20_000 },
  );
  if (error) return null;
  const ids = [...new Set(((links ?? []) as Array<{ session_id: string }>).map((r) => String(r.session_id)))];
  const since = new Date(Date.now() - DEAL_ERASE_WINDOW_MS).toISOString();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error: sErr } = await admin.from("coaching_sessions").select("id").in("id", chunk).gt("erased_at", since).limit(1);
    if (sErr) return null;
    if ((data ?? []).length > 0) return true;
  }
  return false;
}
