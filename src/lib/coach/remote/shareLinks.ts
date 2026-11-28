import { createHash, randomBytes } from "node:crypto";

/**
 * Customer share links (RSS plan Phase 10, 0399; Gong F9.11, F9.12). A rep shares a whole call or a clip with a
 * customer by link. SWITCHED OFF platform-wide until the recording-notice wording (D11) is settled: nothing can be made
 * or opened unless EXTERNAL_SHARING_ENABLED is "true" (an outside setting the founder turns on, §1.5.3). The shared
 * page claims nothing about notice or consent (D11) — it only shows what was shared.
 */
export const SHARING_OFF_MESSAGE =
  "Sharing calls with customers is switched off until the recording-notice wording is settled. Nothing has been shared.";

/** Whether sharing with customers is on (the platform-wide switch). */
export const sharingEnabled = () => process.env.EXTERNAL_SHARING_ENABLED === "true";

/** A new link token (shown once, in the link) and the hash that's stored. */
export function newShareToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, hash: hashShareToken(token) };
}
export const hashShareToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** A token's shape, checked before any lookup. */
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

export type ShareLine = { seq: number; speaker: string; text: string; atMs: number | null };
export type Trim = { start_ms: number; end_ms: number };

/**
 * The lines a link shows: the clip's (by time) or the whole call's, minus any inside an active trim. A line with no
 * time can't be placed in a clip and is left out of one. Pure.
 */
export function sharedLines(lines: ShareLine[], trims: Trim[], clip: { startMs: number; endMs: number } | null): ShareLine[] {
  const inTrim = (at: number | null) => at !== null && trims.some((t) => at >= t.start_ms && at < t.end_ms);
  return lines.filter((l) => {
    if (inTrim(l.atMs)) return false;
    if (!clip) return true;
    return l.atMs !== null && l.atMs >= clip.startMs && l.atMs < clip.endMs;
  });
}

/**
 * Whether a link may carry the recording: only a whole call with no active trims (a clip can't — the file can't be cut,
 * so signing it would hand over the whole call; a trimmed call's file still holds what was trimmed). Pure.
 */
export const shareAudio = (clip: unknown, trims: Trim[]) => !clip && trims.length === 0;
