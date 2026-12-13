import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { activeTrims, type TrimRow } from "./trim";

/**
 * The active trims of many calls (0284), for a service-role read already pinned to the company and made after the
 * caller's access was decided. Throws on a failed read: a caller must refuse to hand out audio rather than treat "couldn't
 * read the trims" as "no trims" — that would play exactly what a manager cut.
 */
export async function activeTrimsBySession(admin: SupabaseClient, companyId: string, sessionIds: string[]): Promise<Map<string, TrimRow[]>> {
  const ids = [...new Set(sessionIds)];
  const rows: Array<TrimRow & { session_id: string }> = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await fetchAllPagedResult<TrimRow & { session_id: string }>(
      (from, to) => admin.from("recording_trims").select("id, session_id, start_ms, end_ms, created_at, trimmed_by").eq("company_id", companyId).in("session_id", ids.slice(i, i + 150)).order("id").range(from, to),
      { label: "recording trims" },
    );
    if (error) throw new Error(`trims read failed: ${error.message}`);
    rows.push(...(data ?? []));
  }
  const restored: string[] = [];
  const trimIds = rows.map((r) => String(r.id));
  for (let i = 0; i < trimIds.length; i += 150) {
    const { data, error } = await admin.from("recording_trim_restores").select("trim_id").eq("company_id", companyId).in("trim_id", trimIds.slice(i, i + 150));
    if (error) throw new Error(`trim restores read failed: ${error.message}`);
    for (const r of (data ?? []) as Array<{ trim_id: string }>) restored.push(String(r.trim_id));
  }
  const out = new Map<string, TrimRow[]>();
  for (const sid of ids) {
    const mine = rows.filter((r) => String(r.session_id) === sid).map((r) => ({ id: String(r.id), start_ms: r.start_ms, end_ms: r.end_ms, created_at: r.created_at, trimmed_by: r.trimmed_by }));
    out.set(sid, activeTrims(mine, restored));
  }
  return out;
}
