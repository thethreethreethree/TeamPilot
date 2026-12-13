import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ASSETS_BUCKET, signAssetUrl } from "@/lib/storage/assets";
import { cutClip } from "@/lib/audio/cutClip";
import { COPY_MAX_BYTES, silenceArgs, trimmedPath, type TrimRange } from "./trimmedAudioRules";

/** ffmpeg's time limit for one copy: inside the route's 300 s, with room to upload. */
export const RENDER_TIMEOUT_MS = 240_000;

/**
 * Make the silenced copy of a call's recording for these trims (trimmedAudioRules.ts). ffmpeg reads the recording
 * through a short signed link, so the server never holds the original in memory; the copy is written with the service
 * role into the call's own folder. Throws with a message for the server log; the route turns it into a sentence.
 */
export async function renderTrimmedAudio(args: { companyId: string; sessionId: string; sourcePath: string; active: TrimRange[] }): Promise<string> {
  const input = await signAssetUrl({ storagePath: args.sourcePath, expiresInSeconds: 600 });
  if (!input) throw new Error("couldn't sign the recording for the copy");
  const bytes = await cutClip(silenceArgs(input, args.active), { timeoutMs: RENDER_TIMEOUT_MS, maxBytes: COPY_MAX_BYTES });
  const path = trimmedPath(args.companyId, args.sessionId, args.active);
  const { error } = await createAdminClient().storage.from(ASSETS_BUCKET).upload(path, bytes, { contentType: "audio/mpeg", upsert: true });
  if (error) throw new Error(`upload failed: ${error.message}`);
  return path;
}

/**
 * After a list or page withheld a call's audio because its silenced copy isn't made yet: make it in the background
 * (`after()`), at most `limit` calls per request, so the next open plays it. Never throws — a failure is logged and the
 * audio stays withheld (closed), never handed out raw.
 */
export async function makeMissingCopies(items: Array<{ companyId: string; sessionId: string; sourcePath: string; active: TrimRange[] }>, limit = 2): Promise<void> {
  for (const it of items.slice(0, limit)) {
    try {
      await renderTrimmedAudio(it);
    } catch (e) {
      console.error(`[trimmed-audio] background copy failed session=${it.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
