import type { SupabaseClient } from "@supabase/supabase-js";
import { NON_SALES_IN } from "@/lib/coach/v5/nonSalesSubjects";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import type { AdoptionCall, AdoptionHit } from "./adoption";
import { stagesAtCalls } from "./trackerContext";
import { unreadSmartCalls, type SmartUnread } from "./smartScans";

/**
 * The reads behind message adoption (adoption.ts), shared by one tracker's Adoption view and the board of all trackers
 * (2026-11-23) so both count the same calls the same way (§2.2). Through the CALLER's client: a manager sees their
 * tree, a rep their own calls. Paged and chunked (100 calls per request), so no capped read can cut hits.
 * Returns null on any failed read — the caller answers with an error, never a lower rate.
 *
 * `stagesFor` (2026-12-08): when a tracker counts only at some deal stages (0420), each call also carries the stage its
 * deal was at when it started — the same read the scan and the preview use (stagesAtCalls) — so adoption's denominator
 * is the calls the tracker actually listened to. Read only when asked; a failed stage read is a failed read.
 *
 * An erased call (0615 erased_at) is left out (supervisor round 74): erasure keeps its stats but deletes its tracker
 * hits, so counting it would say its rep said none of the messages. Scores keep it; adoption can't.
 *
 * `until` (cross-exam round 75): calls that started before it only, so a play that ended is read to its end, not to now.
 *
 * `smart` (0561): when a smart tracker is counted, also the calls whose smart read failed or didn't run (`smartUnread`),
 * which a smart tracker's scope leaves out — each tracker its own (unreadFor, supervisor round 80). A failed read of that is
 * a failed read.
 */
const CHUNK = 100;

export type AdoptionInputs = { sessionsInWindow: number; calls: AdoptionCall[]; hitsByTracker: Map<string, AdoptionHit[]>; smartUnread: SmartUnread };

export async function readAdoptionInputs(db: SupabaseClient, trackerIds: string[], since: string, stagesFor?: { companyId: string } | null, opts: { smart?: boolean; until?: string | null } = {}): Promise<AdoptionInputs | null> {
  const sessions = await fetchAllPagedResult<{ id: string; agent_id: string; started_at: string; context: string | null }>(
    (from, to) => {
      const q = db.from("coaching_sessions").select("id, agent_id, started_at, context").in("context", [...REMOTE_CONTEXTS]).not("session_kind", "in", NON_SALES_IN).is("erased_at", null).gte("started_at", since);
      return (opts.until ? q.lt("started_at", opts.until) : q).order("started_at", { ascending: true }).order("id", { ascending: true }).range(from, to);
    },
    { label: "adoption sessions" },
  );
  if (sessions.error) return null;
  const rows = sessions.data ?? [];
  const ids = rows.map((r) => r.id);

  // A call's current transcript version = its newest stats version; a call with no stats has not been analyzed yet.
  const versionOf = new Map<string, number>();
  const hitsByTracker = new Map<string, AdoptionHit[]>(trackerIds.map((t) => [t, []]));
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const [st, h] = await Promise.all([
      fetchAllPagedResult<{ session_id: string; transcript_version: number }>(
        (from, to) => db.from("session_interaction_stats").select("session_id, transcript_version").in("session_id", chunk).order("session_id").order("transcript_version").range(from, to),
        { label: "adoption stats" },
      ),
      trackerIds.length
        ? fetchAllPagedResult<{ tracker_id: string; session_id: string; transcript_version: number; id: number }>(
            (from, to) => db.from("tracker_hits").select("tracker_id, session_id, transcript_version, id").in("tracker_id", trackerIds).in("session_id", chunk).order("id").range(from, to),
            { label: "adoption hits" },
          )
        : Promise.resolve({ data: [] as Array<{ tracker_id: string; session_id: string; transcript_version: number; id: number }>, error: null }),
    ]);
    if (st.error || h.error) return null;
    for (const s of st.data ?? []) versionOf.set(s.session_id, Math.max(versionOf.get(s.session_id) ?? 0, Number(s.transcript_version)));
    for (const x of h.data ?? []) hitsByTracker.get(x.tracker_id)?.push({ sessionId: x.session_id, version: Number(x.transcript_version) });
  }
  const calls = rows
    .filter((r) => versionOf.has(r.id))
    .map((r) => ({ sessionId: r.id, repId: r.agent_id, startedAt: r.started_at, version: versionOf.get(r.id)!, channel: r.context ?? null }) as AdoptionCall);
  if (stagesFor) {
    const stages = await stagesAtCalls(db, stagesFor.companyId, calls.map((c) => ({ id: c.sessionId, startedAt: c.startedAt })));
    if (stages === "failed") return null;
    for (const c of calls) c.stageAtCall = stages.get(c.sessionId) ?? null;
  }
  const smartUnread: SmartUnread | null = opts.smart ? await unreadSmartCalls(db, calls.map((c) => c.sessionId)) : new Set<string>();
  if (!smartUnread) return null;
  return { sessionsInWindow: rows.length, calls, hitsByTracker, smartUnread };
}
