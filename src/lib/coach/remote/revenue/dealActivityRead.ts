import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { ActivityKind } from "./dealActivity";

/**
 * The calls and logged activities (emails, messages, meetings — 0438) on these deals since a moment, read through the
 * CALLER's client: a call counts only if this person may open it (calls' RLS, the tree, hidden calls), and logged
 * activities follow the deal's own RLS. Ids go in chunks of 150. A failed read returns the step that failed, never a
 * short list — the deal board's Activity column (C-DEAL-06) and the accounts' activity by tier (C-DASH-16) both read
 * here, so the two always count the same things.
 */
const CHUNK = 150;
export type DealActivityRead =
  | { ok: true; calls: Array<{ prospectId: string; startedAt: string }>; logged: Array<{ prospectId: string; kind: ActivityKind; occurredAt: string }> }
  | { ok: false; step: string; message: string };

export async function readDealActivity(db: SupabaseClient, dealIds: string[], since: string): Promise<DealActivityRead> {
  const links: Array<{ prospect_id: string; session_id: string }> = [];
  const logged: Array<{ prospectId: string; kind: ActivityKind; occurredAt: string }> = [];
  for (let i = 0; i < dealIds.length; i += CHUNK) {
    const part = dealIds.slice(i, i + CHUNK);
    const l = await fetchAllPagedResult<{ id: number; prospect_id: string; session_id: string }>(
      (from, to) => db.from("remote_prospect_calls").select("id, prospect_id, session_id").in("prospect_id", part).order("id").range(from, to),
      { label: "activity calls", maxRows: 100_000 },
    );
    if (l.error) return { ok: false, step: "calls", message: l.error.message };
    links.push(...(l.data ?? []).map((r) => ({ prospect_id: String(r.prospect_id), session_id: String(r.session_id) })));
    const a = await fetchAllPagedResult<{ id: number; prospect_id: string; kind: ActivityKind; occurred_at: string }>(
      (from, to) => db.from("deal_activities").select("id, prospect_id, kind, occurred_at").in("prospect_id", part).gte("occurred_at", since).order("id").range(from, to),
      { label: "activity logged", maxRows: 100_000 },
    );
    if (a.error) return { ok: false, step: "logged", message: a.error.message };
    logged.push(...(a.data ?? []).map((r) => ({ prospectId: String(r.prospect_id), kind: r.kind, occurredAt: r.occurred_at })));
  }

  // When each linked call happened — only calls this person may open come back (RLS), and only recent ones matter.
  const startedAt = new Map<string, string>();
  const sessionIds = [...new Set(links.map((l) => l.session_id))];
  for (let i = 0; i < sessionIds.length; i += CHUNK) {
    const s = await fetchAllPagedResult<{ id: string; started_at: string }>(
      (from, to) => db.from("coaching_sessions").select("id, started_at").in("id", sessionIds.slice(i, i + CHUNK)).gte("started_at", since).order("id").range(from, to),
      { label: "activity call dates", maxRows: 100_000 },
    );
    if (s.error) return { ok: false, step: "call dates", message: s.error.message };
    for (const r of s.data ?? []) startedAt.set(String(r.id), r.started_at);
  }
  const calls = links.flatMap((l) => (startedAt.has(l.session_id) ? [{ prospectId: l.prospect_id, startedAt: startedAt.get(l.session_id)! }] : []));
  return { ok: true, calls, logged };
}
