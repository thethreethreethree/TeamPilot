import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ASSETS_BUCKET, downloadAssetBytes } from "@/lib/storage/assets";
import { chunkObjectPath, chunkPrefix, orderedChunkSeqs, startsWithNewRecordingHeader } from "@/lib/coach/v5/stitchSessionAudio";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";

/**
 * Listening to a call while it is live (C-CI-34, 2026-12-26). The live recorder already uploads a chunk of audio about
 * every 15 seconds (stitchSessionAudio.ts owns that storage layout); a manager hears the call by playing those chunks in
 * order as they arrive, so they are about 15 seconds behind it. The only thing written is who started listening and
 * when (live_listens, 0609), for the call's rep to see.
 *
 * Service-role reads, pinned to the session's company and id. The caller's own RLS read of the session (in the route)
 * is what decides whether they may hear it, exactly as it decides whether they may read its live transcript.
 */

/**
 * How many chunks are stored, counted from the first with no gap (the part that plays in order), and whether any is
 * stored past a missing one (supervisor round 65: the listener was told to keep waiting at a hole that only the rep's
 * recorder sending the chunk again can fill). Throws on a failed list.
 */
export async function liveChunkStatus(companyId: string, sessionId: string): Promise<{ chunks: number; gap: boolean }> {
  const { data, error } = await createAdminClient()
    .storage.from(ASSETS_BUCKET)
    .list(chunkPrefix(companyId, sessionId), { limit: 2000 });
  if (error) throw new Error(`[live-audio] chunk list failed session=${sessionId}: ${error.message}`);
  const names = (data ?? []).map((o) => o.name);
  const chunks = orderedChunkSeqs(names).length;
  const gap = names.some((n) => {
    const seq = Number(String(n).replace(/\.webm$/i, ""));
    return Number.isInteger(seq) && seq > chunks;
  });
  return { chunks, gap };
}

/** How many chunks are stored, counted from the first with no gap. Throws on a failed list. */
export async function liveChunkCount(companyId: string, sessionId: string): Promise<number> {
  return (await liveChunkStatus(companyId, sessionId)).chunks;
}

/**
 * One stored chunk, or null when it is not stored. `start` says the chunk begins a recording (the first chunk, or the
 * first after the rep's recorder was restarted), so the player starts afresh from it rather than appending it.
 */
export async function readLiveChunk(
  companyId: string,
  sessionId: string,
  seq: number,
): Promise<{ bytes: Buffer; contentType: string; start: boolean } | null> {
  const dl = await downloadAssetBytes({ storagePath: chunkObjectPath(companyId, sessionId, seq) });
  if (!dl.ok || !dl.bytes) return null;
  return { bytes: dl.bytes, contentType: dl.contentType || "audio/webm", start: startsWithNewRecordingHeader(dl.bytes) };
}

/** True when part of the call has been cut (an active trim): its audio is then never played live. Throws on a failed read. */
export async function liveCallTrimmed(companyId: string, sessionId: string): Promise<boolean> {
  const active = (await activeTrimsBySession(createAdminClient(), companyId, [sessionId])).get(sessionId) ?? [];
  return active.length > 0;
}

/**
 * Whether this listener's start on this call is on the record (review round 64: a live listen the rep could not see).
 * Audio is served to anyone but the call's rep only once it is. Throws on a failed read, so nothing is played unnoted.
 */
export async function liveListenNoted(companyId: string, sessionId: string, listenerId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("live_listens")
    .select("id")
    .eq("company_id", companyId)
    .eq("session_id", sessionId)
    .eq("listener_id", listenerId)
    .limit(1);
  if (error) throw new Error(`[live-audio] listen read failed session=${sessionId}: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * Puts this listener's start on the call's record only when it has none yet, in one database step under a lock on
 * (call, listener) (cross-exam round 67 F5: two reads at once each found none and each wrote one). Throws on a failure.
 */
export async function noteLiveListenIfNone(companyId: string, sessionId: string, repId: string | null, listenerId: string): Promise<void> {
  const { error } = await createAdminClient().rpc("rss_note_live_listen_if_none", {
    p_company: companyId,
    p_session: sessionId,
    p_rep: repId,
    p_listener: listenerId,
  });
  if (error) throw new Error(`[live-audio] listen note failed session=${sessionId}: ${error.message}`);
}

/** Puts a start of live listening on the call's record, for its rep to see. Throws when it could not be written. */
export async function noteLiveListen(companyId: string, sessionId: string, repId: string | null, listenerId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("live_listens")
    .insert({ company_id: companyId, session_id: sessionId, rep_id: repId, listener_id: listenerId });
  if (error) throw new Error(`[live-audio] listen note failed session=${sessionId}: ${error.message}`);
}
