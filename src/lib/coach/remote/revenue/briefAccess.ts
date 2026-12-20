import type { SupabaseClient } from "@supabase/supabase-js";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

/**
 * Whether a reader may see a stored account brief — the ONE place this is decided (§2.2), for the account panel's GET
 * and Pulse's account recaps alike.
 *
 * A brief quotes the calls it read (its basis), so beyond account_briefs' own RLS (0411) two things must hold:
 *   1. none of those calls is hidden from this reader now (hiddenFrom → rss_call_hidden_for, the hide authority);
 *   2. the reader can open every one of them through their OWN client — an account is visible through any one deal on
 *      it, its calls are not (a teammate's call outside the reader's tree).
 * Batched: one hidden check and one call read for every brief's calls together. Throws on any failed read — a route
 * must not show a brief it couldn't confirm is the reader's.
 */
export async function briefVerdicts(db: SupabaseClient, admin: SupabaseClient, viewerId: string, bases: string[][]): Promise<boolean[]> {
  const all = [...new Set(bases.flat())];
  if (!all.length) return bases.map(() => true);
  const shut = await notOpenableBy(db, admin, viewerId, all);
  return bases.map((b) => b.every((id) => !shut.has(id)));
}

/**
 * Which of these calls this reader may NOT open — the one rule for any stored AI text that quotes calls (a deal or
 * account brief, a playbook read, an AI field answer). A call is shut to them when it is hidden from them (hiddenFrom,
 * the hide authority) or when their own client can't read it — a deal moved to them keeps its earlier rep's calls
 * (0457), and a teammate's call outside their tree is not theirs either (review 2026-12-20). Throws on any failed read.
 */
export async function notOpenableBy(db: SupabaseClient, admin: SupabaseClient, viewerId: string, sessionIds: string[]): Promise<Set<string>> {
  const all = [...new Set(sessionIds)];
  if (!all.length) return new Set();
  const hidden = await hiddenFrom(admin, all, viewerId);
  // One row per id at most, so a chunk of 150 ids never reaches a page's 1000 rows.
  const open = new Set<string>();
  for (let i = 0; i < all.length; i += 150) {
    const { data, error } = await db.from("coaching_sessions").select("id").in("id", all.slice(i, i + 150));
    if (error) throw new Error(`quoted calls read failed: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string }>) open.add(String(r.id));
  }
  return new Set(all.filter((id) => hidden.has(id) || !open.has(id)));
}
