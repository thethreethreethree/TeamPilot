import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { ProspectEvent } from "./pipelineChanges";

/**
 * Every event of these prospects from the resolved log (remote_prospect_events_now, 0446), through the CALLER's client,
 * 100 ids a request and paged by id. Null when any read fails — never a partial history (a missing event would move a
 * deal's state). The one reader the changes route and the activity feed share.
 */
export async function loadProspectEvents(db: SupabaseClient, ids: string[]): Promise<ProspectEvent[] | null> {
  const events: ProspectEvent[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const r = await fetchAllPagedResult<{ id: number; prospect_id: string; kind: string; value: Record<string, unknown> | null; created_at: string }>(
      (a, b) => db.from("remote_prospect_events_now").select("id, prospect_id, kind, value, created_at").in("prospect_id", chunk).order("id").range(a, b),
      { label: "prospect events" },
    );
    if (r.error) {
      console.error(`[prospect-events] read failed: ${r.error.message}`);
      return null;
    }
    for (const e of r.data ?? []) events.push({ id: Number(e.id), prospectId: String(e.prospect_id), kind: e.kind, value: e.value, at: e.created_at });
  }
  return events;
}
