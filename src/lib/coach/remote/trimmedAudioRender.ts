import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ASSETS_BUCKET, getAssetObjectInfo, signAssetUrl } from "@/lib/storage/assets";
import { cutClip } from "@/lib/audio/cutClip";
import { clipCopyPath, COPY_MAX_BYTES, silenceArgs, trimmedPath, type TrimRange } from "./trimmedAudioRules";
import { ffmpegArgs, type ClipRange } from "./clipDownload";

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
  // Review 2026-12-13: the recording may be deleted or erased while ffmpeg runs (up to 4 minutes, and a download already
  // under way finishes). Never store a copy of a recording that is gone: check before the upload, and again after it —
  // erasure removes the source first and the copies second, so a copy written after erasure listed the copies is caught
  // here and removed. A failed existence read counts as gone in both checks (the safe direction: at worst the copy is
  // made again on the next open).
  if (!(await getAssetObjectInfo(args.sourcePath))) throw new Error("the recording is gone; no copy stored");
  const path = trimmedPath(args.companyId, args.sessionId, args.active);
  const store = createAdminClient().storage.from(ASSETS_BUCKET);
  const { error } = await store.upload(path, bytes, { contentType: "audio/mpeg", upsert: true });
  if (error) throw new Error(`upload failed: ${error.message}`);
  if (!(await getAssetObjectInfo(args.sourcePath))) {
    const { error: rmErr } = await store.remove([path]);
    throw new Error(`the recording was removed during the copy; copy ${rmErr ? `NOT removed: ${rmErr.message}` : "removed"}`);
  }
  return path;
}

/**
 * After a list or page withheld a call's audio because its silenced copy isn't made yet: make it in the background
 * (`after()`), at most `limit` calls per request, so the next open plays it. Never throws — a failure is logged and the
 * audio stays withheld (closed), never handed out raw.
 */
/** Copies being made by this server right now, by path: a page loaded twice doesn't make the same copy twice at once. */
const IN_FLIGHT = new Set<string>();

// Review 2026-12-13: ONE copy per background run — a copy may take RENDER_TIMEOUT_MS, and a second one after it would
// outrun the route's 300 s and be cut off part-way. The next open asks for the next one.
export async function makeMissingCopies(items: Array<{ companyId: string; sessionId: string; sourcePath: string; active: TrimRange[] }>, limit = 1): Promise<void> {
  const todo = items.filter((it) => !IN_FLIGHT.has(trimmedPath(it.companyId, it.sessionId, it.active))).slice(0, limit);
  for (const it of todo) {
    const key = trimmedPath(it.companyId, it.sessionId, it.active);
    IN_FLIGHT.add(key);
    try {
      await renderTrimmedAudio(it);
    } catch (e) {
      console.error(`[trimmed-audio] background copy failed session=${it.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      IN_FLIGHT.delete(key);
    }
  }
}

/**
 * Cut a saved clip out of the recording and store it as its own file (clipCopyPath), with the same before-and-after
 * existence checks as the silenced copy: a recording erased while ffmpeg runs never leaves a clip behind.
 */
export async function renderClipCopy(args: { companyId: string; sessionId: string; sourcePath: string; range: ClipRange }): Promise<string> {
  const input = await signAssetUrl({ storagePath: args.sourcePath, expiresInSeconds: 600 });
  if (!input) throw new Error("couldn't sign the recording for the clip");
  const bytes = await cutClip(ffmpegArgs(input, args.range), { timeoutMs: RENDER_TIMEOUT_MS, maxBytes: COPY_MAX_BYTES });
  if (!(await getAssetObjectInfo(args.sourcePath))) throw new Error("the recording is gone; no clip stored");
  const path = clipCopyPath(args.companyId, args.sessionId, args.range);
  const store = createAdminClient().storage.from(ASSETS_BUCKET);
  const { error } = await store.upload(path, bytes, { contentType: "audio/mpeg", upsert: true });
  if (error) throw new Error(`upload failed: ${error.message}`);
  if (!(await getAssetObjectInfo(args.sourcePath))) {
    const { error: rmErr } = await store.remove([path]);
    throw new Error(`the recording was removed during the clip; clip ${rmErr ? `NOT removed: ${rmErr.message}` : "removed"}`);
  }
  return path;
}

/** As makeMissingCopies, for clip copies: one per background run, never twice at once, a failure only logged. */
export async function makeMissingClipCopies(items: Array<{ companyId: string; sessionId: string; sourcePath: string; range: ClipRange }>, limit = 1): Promise<void> {
  const todo = items.filter((it) => !IN_FLIGHT.has(clipCopyPath(it.companyId, it.sessionId, it.range))).slice(0, limit);
  for (const it of todo) {
    const key = clipCopyPath(it.companyId, it.sessionId, it.range);
    IN_FLIGHT.add(key);
    try {
      await renderClipCopy(it);
    } catch (e) {
      console.error(`[clip-copy] background clip failed session=${it.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      IN_FLIGHT.delete(key);
    }
  }
}
