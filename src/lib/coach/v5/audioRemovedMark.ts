import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * Marks a call's audio as removed BEFORE its bytes are removed (0610, cross-exam round 66), so a live recorder's chunk
 * still being retried is refused by the audio-chunk route instead of landing after the deletion. One writer for the
 * three removal paths (delete-recording, the retention purge, erasure), so the rule is not copied into each.
 *
 * Before 0610 is applied the column does not exist: that is reported as `skipped`, and the removal goes ahead as it
 * did before the column existed, rather than blocking every deletion on a migration.
 */
export type MarkResult = { ok: true; skipped?: true } | { ok: false; message: string };

export async function markAudioRemoved(db: SupabaseClient, companyId: string, sessionId: string, now = new Date()): Promise<MarkResult> {
  const { error } = await db.from("coaching_sessions").update({ audio_removed_at: now.toISOString() }).eq("id", sessionId).eq("company_id", companyId);
  if (!error) return { ok: true };
  if (isMissingColumnError(error, "audio_removed_at")) return { ok: true, skipped: true };
  return { ok: false, message: error.message };
}

/** What a writer answers when a call's recording was removed (the audio-chunk route's own words). */
export const AUDIO_REMOVED_LINE = "This call's recording was deleted, so its audio isn't stored again.";

/**
 * Was this write refused because the call's recording was removed (0612's trigger, supervisor round 67)? The database
 * refuses every writer that tries to give a marked call a recording; the writer then deletes the file it just stored.
 */
export function isAudioRemovedRefusal(error: { message?: string | null } | null | undefined): boolean {
  return Boolean(error && String(error.message ?? "").includes("RSS: audio removed"));
}
