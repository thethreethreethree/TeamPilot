import { ASSETS_BUCKET } from "@/lib/storage/assets";
import { chunkPrefix, finalRecordingPath } from "@/lib/coach/v5/stitchSessionAudio";
import { trimmedFolder } from "@/lib/coach/remote/trimmedAudioRules";

/**
 * Remove one session's audio bytes from storage.
 *
 * EXTRACTED FROM `recording-purge-cron` when a second caller appeared — the manager delete control. Copying that
 * loop body would have put the most dangerous branch in this codebase in two places, and the branch is dangerous
 * for a reason that is not obvious from reading it:
 *
 *   **`storage.remove()` on a path that does not exist returns NO error.** So a caller that guesses at the shape
 *   of `audio_asset_url`, removes nothing, and then nulls the column reports a successful deletion while the audio
 *   survives forever — unreferenced, unfindable, and still a recording of a real customer conversation. That is
 *   the false-ok write class, in the one place it must never exist: the code whose whole job is to make a
 *   deletion promise true.
 *
 * SO A POINTER WE DO NOT RECOGNISE IS NOT DELETED. Three writers touch `audio_asset_url` and they do not agree on
 * its shape: `upload-recording` writes `${ASSETS_BUCKET}/${path}`, the session PATCH route's zod accepts a full
 * URL. If it is not bucket-relative we cannot know whether the object exists, so we refuse and say so, rather than
 * clearing the pointer and calling it done.
 *
 * "ALREADY GONE" IS DIFFERENT FROM "NOT FOUND BY US", and both converge: a remove that reports the object missing
 * is a success, because the desired end state — no bytes — already holds. Only a real storage failure is a
 * failure, and then the caller must leave the row alone so the pointer still names a live asset.
 *
 * INJECTED CLIENT, NOT AN IMPORTED ONE. `createAdminClient` reaches the network, so a module that constructs its
 * own could not be tested. The rules above are exactly the rules that must be tested, so the client arrives as an
 * argument narrow enough for a fake to satisfy.
 */

/** The slice of a Supabase storage client this needs. Narrow so a test can implement it. */
export type RecordingStorage = {
  from(bucket: string): {
    remove(paths: string[]): Promise<{ error: { message: string } | null }>;
    list(
      prefix: string,
      options?: { limit?: number },
    ): Promise<{ data: { name: string }[] | null; error?: { message: string } | null }>;
  };
};

export type RemoveRecordingResult =
  /** The bytes are gone (or were already). The caller may now clear the pointer. */
  | { ok: true; chunksRemoved: number }
  /** The pointer is not a shape we recognise. Do NOT clear it — flag it. */
  | { ok: false; reason: "malformed-pointer" }
  /** Storage refused. Do NOT clear the pointer, or it will orphan a live asset. */
  | { ok: false; reason: "storage-failed"; message: string };

/** A remove error that means the object is not there — which is the end state we wanted anyway. */
function isAlreadyGone(message: string): boolean {
  return /not found|does not exist/i.test(message);
}

/**
 * Whether a pointer has the one shape this module can remove (bucket-relative). Exported so the purge cron can set the
 * others aside before it fills a batch, from this same rule rather than a copy of it (CLAUDE.md §2.2).
 */
export function isRemovablePointer(audioAssetUrl: string): boolean {
  return audioAssetUrl.startsWith(`${ASSETS_BUCKET}/`);
}

export async function removeRecordingAudio(
  storage: RecordingStorage,
  args: { audioAssetUrl: string; companyId: string | null; sessionId: string },
): Promise<RemoveRecordingResult> {
  const { audioAssetUrl, companyId, sessionId } = args;

  if (!isRemovablePointer(audioAssetUrl)) {
    return { ok: false, reason: "malformed-pointer" };
  }
  const path = audioAssetUrl.slice(ASSETS_BUCKET.length + 1);

  const { error: rmErr } = await storage.from(ASSETS_BUCKET).remove([path]);
  if (rmErr && !isAlreadyGone(rmErr.message)) {
    return { ok: false, reason: "storage-failed", message: rmErr.message };
  }

  /**
   * The incremental chunk objects, too.
   *
   * A cleanly-stopped session's chunks are orphaned: the full-blob persist set `audio_asset_url`, so
   * `stitchSessionAudio` — which deletes chunks on success — never ran. They live under
   * `${company}/${session}/chunks/`, keyed on the SESSION id, which is not derivable from the audio path
   * (that uses a fileId). Hence both ids.
   *
   * Best-effort and idempotent. Orphaned chunks are wasteful rather than harmful, and a failure here must not
   * stop the caller clearing a pointer whose main object is already gone — that would leave the row pointing at
   * nothing and retrying forever.
   */
  let chunksRemoved = 0;
  if (companyId) {
    const prefix = chunkPrefix(companyId, sessionId);
    try {
      const { data: chunkObjs, error: listErr } = await storage.from(ASSETS_BUCKET).list(prefix, { limit: 2000 });
      // Still best-effort (see above), but no longer silent (review 2026-12-14): a chunk is a piece of the call's audio.
      if (listErr) console.error(`[removeRecordingAudio] chunk list failed session=${sessionId}: ${listErr.message}`);
      const names = (chunkObjs ?? []).map((o) => `${prefix}/${o.name}`);
      if (names.length > 0) {
        const { error: rmChunksErr } = await storage.from(ASSETS_BUCKET).remove(names);
        if (rmChunksErr && !isAlreadyGone(rmChunksErr.message)) {
          console.error(`[removeRecordingAudio] chunk removal failed session=${sessionId}: ${rmChunksErr.message}`);
        } else {
          chunksRemoved = names.length;
        }
      }
    } catch (e) {
      console.error(`[removeRecordingAudio] chunk cleanup threw session=${sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    }
    // The silenced copies of a trimmed call (trimmedAudioRules.ts): the same customer's voice, minus the cuts — not
    // waste like a chunk, so NOT best-effort (review 2026-12-13: a swallowed failure reported "deleted" while a copy
    // stayed). A failure leaves the pointer for a retry, and the retry is safe: removing the already-removed main object
    // returns no error (see above), so the next run gets straight to the copies.
    const folder = trimmedFolder(companyId, sessionId);
    let listed: { data: { name: string }[] | null; error?: { message: string } | null };
    try {
      listed = await storage.from(ASSETS_BUCKET).list(folder, { limit: 1000 });
    } catch (e) {
      return { ok: false, reason: "storage-failed", message: `listing silenced copies: ${e instanceof Error ? e.message : String(e)}` };
    }
    if (listed.error) return { ok: false, reason: "storage-failed", message: `listing silenced copies: ${listed.error.message}` };
    const copies = (listed.data ?? []).map((o) => `${folder}/${o.name}`);
    if (copies.length > 0) {
      const { error: cErr } = await storage.from(ASSETS_BUCKET).remove(copies);
      if (cErr && !isAlreadyGone(cErr.message)) return { ok: false, reason: "storage-failed", message: `removing silenced copies: ${cErr.message}` };
    }
  }

  return { ok: true, chunksRemoved };
}

/**
 * Remove EVERY audio object stored under one session's own folder — its live chunks and its canonical stitched
 * file — and FAIL if storage refuses or cannot list. For legal erasure (CLAUDE.md §3.1.1 item 2: recordings are
 * deleted), where "best effort" is not good enough: a chunk is a piece of the customer's recorded voice.
 *
 * WHY ERASURE NEEDS THIS AS WELL AS removeRecordingAudio (2026-11-23):
 *   · removeRecordingAudio's chunk cleanup swallows errors by design (retention/delete must not strand a pointer),
 *     so an erasure could report success with chunks still stored;
 *   · it only runs for a call that HAS a recording pointer. A live call whose chunks were never stitched (a crash,
 *     a lost tab) has no pointer and its chunks were never touched; nor was a stitched file whose pointer write
 *     failed.
 *
 * Paths are derived from the ids, so nothing is guessed: the stitched file's path is fixed
 * (finalRecordingPath), and remove() on a missing path is not an error, which here is the end state wanted.
 * Chunks are listed and removed until a listing comes back empty (bounded), because a listing is capped.
 */
export async function removeSessionChunks(
  storage: RecordingStorage,
  args: { companyId: string; sessionId: string },
): Promise<{ ok: true; removed: number } | { ok: false; reason: "storage-failed"; message: string }> {
  const prefix = chunkPrefix(args.companyId, args.sessionId);
  const bucket = storage.from(ASSETS_BUCKET);
  let removed = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await bucket.list(prefix, { limit: 1000 });
    if (error) return { ok: false, reason: "storage-failed", message: `listing chunks: ${error.message}` };
    const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
    if (names.length === 0) {
      const { error: fErr } = await bucket.remove([finalRecordingPath(args.companyId, args.sessionId)]);
      if (fErr && !isAlreadyGone(fErr.message)) return { ok: false, reason: "storage-failed", message: fErr.message };
      // The silenced copies of a trimmed call (review 2026-12-13) are the customer's voice too: listed and removed, and
      // a failure to list or remove them fails the erasure.
      const folder = trimmedFolder(args.companyId, args.sessionId);
      const { data: copies, error: cErr } = await bucket.list(folder, { limit: 1000 });
      if (cErr) return { ok: false, reason: "storage-failed", message: `listing silenced copies: ${cErr.message}` };
      const copyNames = (copies ?? []).map((o) => `${folder}/${o.name}`);
      if (copyNames.length > 0) {
        const { error: xErr } = await bucket.remove(copyNames);
        if (xErr && !isAlreadyGone(xErr.message)) return { ok: false, reason: "storage-failed", message: xErr.message };
        removed += copyNames.length;
      }
      return { ok: true, removed };
    }
    const { error: rErr } = await bucket.remove(names);
    if (rErr && !isAlreadyGone(rErr.message)) return { ok: false, reason: "storage-failed", message: rErr.message };
    removed += names.length;
  }
  return { ok: false, reason: "storage-failed", message: "chunks were still listed after 20 removal rounds" };
}
