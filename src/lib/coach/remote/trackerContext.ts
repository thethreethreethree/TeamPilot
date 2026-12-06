import type { SupabaseClient } from "@supabase/supabase-js";
import { conversationDurationSeconds } from "@/lib/coach/conversationDuration";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * What a tracker's scope needs to know about a call (0420, RSS Phase 16c; Gong F11.3): how long it was, and which stage
 * its deal was at when it started. Shared by the keyword scan, the smart-tracker scan and the preview, so they agree.
 */

/**
 * The call's length in ms, on the SAME base as its lines' times (review 2026-12-01). A line's time is measured from the
 * recording's start (audioBaseIso), so the length must be too:
 *   · an uploaded recording knows its length (audio_duration_seconds);
 *   · a live call is scanned when the rep presses Stop — before ended_at exists, and ended_at would include the naming
 *     step — so its length is its last timed line (the recording ends with the talk).
 * When neither is known, the session's open-to-close span (conversationDurationSeconds) is the last resort; null when
 * nothing is known (a window from the end, or as a share, then can't place a line).
 */
export function callLengthMs(
  s: { audio_duration_seconds?: number | null; started_at?: string | null; ended_at?: string | null },
  lineTimesMs: Array<number | null> = [],
): number | null {
  if (s.audio_duration_seconds != null && Number(s.audio_duration_seconds) > 0) return Number(s.audio_duration_seconds) * 1000;
  const timed = lineTimesMs.filter((t): t is number => t !== null && Number.isFinite(t));
  if (timed.length) return Math.max(...timed) || null;
  const secs = conversationDurationSeconds(s.audio_duration_seconds ?? null, s.started_at ?? null, s.ended_at ?? null);
  return secs === null || !(secs > 0) ? null : secs * 1000;
}

/**
 * The stage the call's deal was at when the call started: the deal it's linked to (remote_prospect_calls, one per call),
 * then that deal's latest stage event at or before the call's start (0303's append-only log). null = no deal, no start
 * time, or no stage yet; "failed" = a read failed (a staged tracker then skips the call — never "any stage").
 * Service-role reads, pinned to the company.
 */
export async function stageAtCall(admin: SupabaseClient, companyId: string, sessionId: string, startedAt: string | null): Promise<string | null | "failed"> {
  // One definition of "the stage at the call's start" (§2.2): the batched reader, for one call.
  const m = await stagesAtCalls(admin, companyId, [{ id: sessionId, startedAt }]);
  if (m === "failed") {
    console.error(`[trackerContext] stage read failed session=${sessionId}`);
    return "failed";
  }
  return m.get(sessionId) ?? null;
}

/**
 * The same, for many calls at once (the preview's 100): one read of their deal links and one of those deals' stage
 * events. Map of session id → stage at its start (null = no deal / no stage); "failed" when a read failed.
 */
export async function stagesAtCalls(
  db: SupabaseClient,
  companyId: string,
  calls: Array<{ id: string; startedAt: string | null }>,
): Promise<Map<string, string | null> | "failed"> {
  const out = new Map<string, string | null>(calls.map((c) => [c.id, null]));
  if (!calls.length) return out;
  // One deal per call (0303's unique session_id), so at most one link per call; ≤150 calls per request.
  const links: Array<{ session_id: string; prospect_id: string }> = [];
  for (let i = 0; i < calls.length; i += 150) {
    const { data, error } = await db.from("remote_prospect_calls").select("session_id, prospect_id").eq("company_id", companyId).in("session_id", calls.slice(i, i + 150).map((c) => c.id));
    if (error) return "failed";
    links.push(...((data ?? []) as typeof links));
  }
  const dealOf = new Map(links.map((l) => [String(l.session_id), String(l.prospect_id)]));
  const deals = [...new Set(dealOf.values())];
  if (!deals.length) return out;
  // Every stage event of those deals, paged by the unique id (a capped read could drop the event that applies).
  const evs: Array<{ id: number; prospect_id: string; value: { label?: unknown } | null; created_at: string }> = [];
  for (let i = 0; i < deals.length; i += 150) {
    const r = await fetchAllPagedResult<(typeof evs)[number]>(
      (f, t) => db.from("remote_prospect_events_now").select("id, prospect_id, value, created_at").eq("company_id", companyId).eq("kind", "stage").in("prospect_id", deals.slice(i, i + 150)).order("id").range(f, t),
      { label: "deal stage events" },
    );
    if (r.error) return "failed";
    evs.push(...(r.data ?? []));
  }
  const byDeal = new Map<string, Array<{ id: number; at: string; label: string | null }>>();
  for (const e of evs) {
    const label = typeof e.value?.label === "string" && e.value.label.trim() ? e.value.label.trim() : null;
    byDeal.set(String(e.prospect_id), [...(byDeal.get(String(e.prospect_id)) ?? []), { id: Number(e.id), at: e.created_at, label }]);
  }
  for (const c of calls) {
    const deal = dealOf.get(c.id);
    if (!deal || !c.startedAt) continue;
    const at = Date.parse(c.startedAt);
    const before = (byDeal.get(deal) ?? []).filter((e) => Date.parse(e.at) <= at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
    out.set(c.id, before[0]?.label ?? null);
  }
  return out;
}
