import { createHash } from "node:crypto";

/**
 * A call's recording with its trimmed sections SILENCED (review 2026-12-13). A trim (0284) is a privacy promise, and a
 * player that skips the cut can't keep it while the raw file's link reaches the browser: the link can be copied, the
 * skip lags up to a quarter second, and a clip's link opens the whole file. So when a call has active trims, every
 * player is handed this copy instead — the same length (every timestamp still lines up), with the cut stretches made
 * silent on the server. Pure, so the rules are tested.
 *
 * One copy per set of active trims: its name is a hash of their ranges, so a new trim or a restore names a different
 * copy and an old one is never served for a set it doesn't match. Copies live under the call's own folder
 * ({company}/{session}/trimmed/), where deleting or erasing the call's audio removes them (removeRecordingAudio.ts).
 */
export type TrimRange = { start_ms: number; end_ms: number };

/** Silence reaches this far past each side of a trim: the MP3 encoder shifts audio by a few tens of milliseconds. */
export const MUTE_MARGIN_MS = 300;
/** The copy's encoder settings: speech, mono. 48 kbps keeps a three-hour call near 65 MB. */
export const COPY_BITRATE = "48k";
export const COPY_MAX_BYTES = 150 * 1024 * 1024;

export function trimmedFolder(companyId: string, sessionId: string): string {
  return `${companyId}/${sessionId}/trimmed`;
}

/** The copy's file name for this set of trims (order-free). */
export function trimmedName(active: TrimRange[]): string {
  const key = [...active].map((t) => `${t.start_ms}-${t.end_ms}`).sort().join(",");
  return `${createHash("sha256").update(key).digest("hex").slice(0, 24)}.mp3`;
}

export function trimmedPath(companyId: string, sessionId: string, active: TrimRange[]): string {
  return `${trimmedFolder(companyId, sessionId)}/${trimmedName(active)}`;
}

/**
 * A saved clip's own copy (outside storage review 2026-12-14): a teammate who may hear an approved clip but not the
 * call gets only the clip, never a link to the whole recording. Kept in the call's copies folder, so erasing, deleting
 * or purging the recording removes it with the silenced copies (removeRecordingAudio).
 */
export function clipCopyPath(companyId: string, sessionId: string, range: { startMs: number; endMs: number }): string {
  return `${trimmedFolder(companyId, sessionId)}/clip-${Math.max(0, Math.floor(range.startMs))}-${Math.max(0, Math.floor(range.endMs))}.mp3`;
}

const secs = (ms: number) => (Math.max(0, ms) / 1000).toFixed(3);

/** ffmpeg arguments: read the recording, silence every trim (with the margin), write MP3 to stdout. */
export function silenceArgs(inputUrl: string, active: TrimRange[]): string[] {
  if (!active.length) throw new Error("no trims to silence");
  const spans = active.map((t) => `between(t,${secs(t.start_ms - MUTE_MARGIN_MS)},${secs(t.end_ms + MUTE_MARGIN_MS)})`).join("+");
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-i", inputUrl,
    "-vn", "-af", `volume=enable='${spans}':volume=0`,
    "-ac", "1", "-codec:a", "libmp3lame", "-b:a", COPY_BITRATE,
    "-id3v2_version", "0",
    "-f", "mp3", "pipe:1",
  ];
}
