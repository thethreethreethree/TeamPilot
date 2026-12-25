import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { loadCallsByIds } from "./dealCalls";
import { AccountReadError } from "./accounts";
import { ACCOUNT_CALLS, ACCOUNT_LINES } from "./accountBrief";
import { inWindow } from "./briefWindow";

/**
 * The account's newest phone/video sales calls the caller may hear, with transcripts — chosen straight from the call
 * links of the deals they can see, newest first (review 2026-11-30: the display timeline is capped and crowded by deal
 * changes and to-dos, and older code cut to 8 before dropping in-person calls). Every read through the caller's client;
 * ids go 150 a request (the URL limit). null when the account isn't theirs; throws AccountReadError on a failed read.
 */
export async function accountCalls(
  db: SupabaseClient,
  aid: string,
  since?: string,
  // The research report (C-AI-31) reads deeper than the brief; the brief keeps its own limits.
  limits: { maxCalls: number; maxLines: number } = { maxCalls: ACCOUNT_CALLS, maxLines: ACCOUNT_LINES },
): Promise<{ linked: number; calls: Awaited<ReturnType<typeof loadCallsByIds>> } | null> {
  const { data: acc, error: aErr } = await db.from("accounts_current").select("id").eq("id", aid).maybeSingle();
  if (aErr) throw new AccountReadError(`account: ${aErr.message}`);
  if (!acc) return null;
  // Review 2026-12-14: `.limit(500)` on random uuids dropped an arbitrary set of a large account's deals, and the brief's
  // newest calls and its staleness check read only the rest. Every deal now, paged.
  const { data: ds, error: dErr } = await fetchAllPagedResult<{ id: string }>((from, to) => db.from("remote_prospects_current").select("id").eq("account_id", aid).order("id").range(from, to), { label: "account deals" });
  if (dErr) throw new AccountReadError(`deals: ${dErr.message}`);
  const dealIds = ((ds ?? []) as Array<{ id: string }>).map((d) => String(d.id));
  const ids: string[] = [];
  for (let i = 0; i < dealIds.length; i += 150) {
    const links = await fetchAllPagedResult<{ id: number; session_id: string }>((from, to) => db.from("remote_prospect_calls").select("id, session_id").in("prospect_id", dealIds.slice(i, i + 150)).order("id").range(from, to));
    if (links.error) throw new AccountReadError(`call links: ${links.error.message}`);
    for (const l of links.data ?? []) ids.push(String(l.session_id));
  }
  const unique = [...new Set(ids)];
  type S = { id: string; started_at: string; context: string | null; session_kind: string | null };
  const sessions: S[] = [];
  for (let i = 0; i < unique.length; i += 150) {
    const { data, error } = await db.from("coaching_sessions").select("id, started_at, context, session_kind").in("id", unique.slice(i, i + 150));
    if (error) throw new AccountReadError(`calls: ${error.message}`);
    sessions.push(...((data ?? []) as S[]));
  }
  const newest = sessions
    .filter((s) => isRemoteContext(s.context) && isSalesCall(s.session_kind ?? "sales") && inWindow(s.started_at, since))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))
    .slice(0, limits.maxCalls)
    .map((s) => s.id);
  const calls = await loadCallsByIds(db, newest, limits);
  return { linked: unique.length, calls };
}
