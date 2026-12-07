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
  const hidden = await hiddenFrom(admin, all, viewerId);
  const open = new Set<string>();
  for (let i = 0; i < all.length; i += 150) {
    const { data, error } = await db.from("coaching_sessions").select("id").in("id", all.slice(i, i + 150));
    if (error) throw new Error(`brief calls read failed: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string }>) open.add(String(r.id));
  }
  return bases.map((b) => b.every((id) => !hidden.has(id) && open.has(id)));
}
