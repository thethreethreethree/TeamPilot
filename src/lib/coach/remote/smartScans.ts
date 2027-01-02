import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { isMissingColumnError, isMissingRelationError } from "@/lib/coach/v5/migrationGuard";
import type { SmartUnread } from "./smartUnread";

export { addUnread, unreadFor, type SmartUnread } from "./smartUnread";

/**
 * Reads which of these calls a smart tracker never heard: each call's newest smart_tracker_scans row. A call with no row
 * counts as read, as before 0561. A smart tracker never heard an unread call, so its readers (adoption, plays, "doesn't
 * mention", briefs, Win/Loss) leave it out instead of counting it as "didn't say it" — per tracker (unreadFor). Through
 * the caller's client (0561's select rule = tracker_hits'). null = the read failed (callers fail, never guess); a missing
 * table (0561 not applied) is an empty set; a missing column (0627 not applied) reads every failed read as whole.
 */
export async function unreadSmartCalls(db: SupabaseClient, sessionIds: string[]): Promise<SmartUnread | null> {
  const ids = [...new Set(sessionIds)];
  const out: Set<string> & { only?: Map<string, Set<string>> } = new Set();
  if (!ids.length) return out;
  type Row = { id: number; session_id: string; ok: boolean; unread_tracker_ids?: string[] | null };
  const read = (cols: "id, session_id, ok, unread_tracker_ids" | "id, session_id, ok") => fetchAllPagedIn<Row>(ids, (chunk, from, to) => db.from("smart_tracker_scans").select(cols as "id, session_id, ok, unread_tracker_ids").in("session_id", chunk).order("id").range(from, to), { label: "smart tracker scans" });
  const codeOf = (e: unknown) => (e as { code?: string }).code ?? null;
  const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
  let rows: Row[];
  try {
    try {
      rows = await read("id, session_id, ok, unread_tracker_ids");
    } catch (e) {
      if (!isMissingColumnError({ message: messageOf(e), code: codeOf(e) }, "unread_tracker_ids")) throw e;
      rows = await read("id, session_id, ok");
    }
  } catch (e) {
    const message = messageOf(e);
    if (isMissingRelationError({ message, code: codeOf(e) }, "smart_tracker_scans")) return out;
    console.error(`[smartScans] read failed: ${message}`);
    return null;
  }
  const newest = new Map<string, Row>();
  for (const r of rows) {
    const had = newest.get(String(r.session_id));
    if (!had || Number(r.id) > Number(had.id)) newest.set(String(r.session_id), r);
  }
  for (const r of newest.values()) {
    if (r.ok !== false) continue;
    const sid = String(r.session_id);
    const some = Array.isArray(r.unread_tracker_ids) ? r.unread_tracker_ids.map(String) : null;
    if (some && some.length) {
      out.only ??= new Map();
      out.only.set(sid, new Set(some));
    } else out.add(sid);
  }
  return out;
}
