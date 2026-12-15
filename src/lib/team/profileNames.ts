import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * Display names for a set of member ids, read through the caller's client (row-level security decides who is
 * visible). Read in groups of 100 ids (fetchAllPagedIn): the three callers built one `.or(id.eq.…)` filter from every
 * id, about 45 URL bytes each, so past a few hundred members the request URL grew past what the gateway accepts and
 * every name fell back to the default (audit 2026-12-15).
 *
 * Names are decoration on rows that already carry their facts, so a failed read keeps the callers' fallback name
 * rather than failing the page; it is logged instead of passing unseen.
 */
export async function profileNames(db: Pick<SupabaseClient, "from">, ids: Iterable<string>, label: string): Promise<Map<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  const names = new Map<string, string>();
  if (unique.length === 0) return names;
  try {
    const rows = await fetchAllPagedIn<{ id: string; full_name: string | null }>(
      unique,
      (chunk, from, to) => db.from("profiles").select("id, full_name").in("id", chunk).order("id", { ascending: true }).range(from, to),
      { label: `${label} names` },
    );
    for (const r of rows) if (r.full_name) names.set(r.id, r.full_name);
  } catch (e) {
    console.error(`[${label}] member names read failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  return names;
}
