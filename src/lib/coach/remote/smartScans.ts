import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { isMissingRelationError } from "@/lib/coach/v5/migrationGuard";

/**
 * Calls whose newest smart-tracker read did not work (0561): the AI answer was unreadable, a read or write failed, or
 * the read did not run (§3.4 control). A smart tracker never heard such a call, so its readers (adoption, "doesn't
 * mention") leave it out instead of counting it as "didn't say it". A call with no row counts as read, as before 0561.
 * Through the caller's client (0561's select rule = tracker_hits'). null = the read failed (callers fail, never guess);
 * a missing table (0561 not applied) is an empty set.
 */
export async function unreadSmartCalls(db: SupabaseClient, sessionIds: string[]): Promise<Set<string> | null> {
  const ids = [...new Set(sessionIds)];
  if (!ids.length) return new Set();
  type Row = { id: number; session_id: string; ok: boolean };
  let rows: Row[];
  try {
    rows = await fetchAllPagedIn<Row>(ids, (chunk, from, to) => db.from("smart_tracker_scans").select("id, session_id, ok").in("session_id", chunk).order("id").range(from, to), { label: "smart tracker scans" });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (isMissingRelationError({ message, code: (e as { code?: string }).code ?? null }, "smart_tracker_scans")) return new Set();
    console.error(`[smartScans] read failed: ${message}`);
    return null;
  }
  const newest = new Map<string, Row>();
  for (const r of rows) {
    const had = newest.get(String(r.session_id));
    if (!had || Number(r.id) > Number(had.id)) newest.set(String(r.session_id), r);
  }
  return new Set([...newest.values()].filter((r) => r.ok === false).map((r) => String(r.session_id)));
}
