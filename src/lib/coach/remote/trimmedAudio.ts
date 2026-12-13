import "server-only";
import { ASSETS_BUCKET, assetUrlToStoragePath, getAssetObjectInfo } from "@/lib/storage/assets";
import { trimmedPath, type TrimRange } from "./trimmedAudioRules";

/**
 * Which file a player may be handed for a call (review 2026-12-13; trimmedAudioRules.ts says why). No active trims: the
 * recording itself. Active trims: the silenced copy for exactly those trims — or, while it isn't made yet (or its
 * check fails), nothing: `preparing`. The raw file is never the answer for a call with trims. The copy is made by
 * POST /api/coach/remote/:id/trimmed-audio (the one place ffmpeg runs for it), which the call's page asks for.
 */
export type Playable = { path: string } | { preparing: true };

export async function playablePath(args: { companyId: string; sessionId: string; sourcePath: string; active: TrimRange[] }): Promise<Playable> {
  if (!args.active.length) return { path: args.sourcePath };
  const copy = trimmedPath(args.companyId, args.sessionId, args.active);
  return (await getAssetObjectInfo(copy)) ? { path: copy } : { preparing: true };
}

/**
 * The same rule for a stored pointer (lists sign many at once): the recording's pointer when the call has no active
 * trims; its silenced copy's pointer when it has trims and the copy exists; otherwise null — withheld. An outside link
 * can't be copied, so a call with trims and an outside link is withheld too.
 */
export async function playableAsset(args: { companyId: string; sessionId: string; audioAssetUrl: string | null; active: TrimRange[] }): Promise<string | null> {
  if (!args.active.length) return args.audioAssetUrl;
  const sourcePath = assetUrlToStoragePath(args.audioAssetUrl);
  if (!sourcePath) return null;
  const play = await playablePath({ companyId: args.companyId, sessionId: args.sessionId, sourcePath, active: args.active });
  return "path" in play ? `${ASSETS_BUCKET}/${play.path}` : null;
}
