/**
 * Clip download (Gong F9.13 "download a snippet"; founder picker 2026-12-07: cut on a Vercel route with a bundled
 * ffmpeg). Pure rules; the download route does the IO and lib/audio/cutClip.ts runs ffmpeg.
 *
 * A clip is a start and an end on the call's own audio clock — the same milliseconds the player, saved clips and trims
 * use. It is cut to an MP3 (plays everywhere) on the server, so the browser never downloads the whole call.
 *
 * TRIMS ARE A PRIVACY PROMISE (the whole-call download's rule, narrowed): a clip that overlaps a section a manager
 * trimmed is refused, because the cut would hand out what was trimmed away. A clip clear of every trim is fine.
 */
import type { TrimRow } from "./trim";

export const CLIP_MIN_MS = 1000;
/** Ten minutes: an MP3 of that is ~7 MB and cuts well inside the route's time limit. */
export const CLIP_MAX_MS = 10 * 60_000;

export type ClipRange = { startMs: number; endMs: number };

/** The range from the query, or a sentence for the person. sessionMs null = the call's length is unknown. */
export function parseClipRange(start: string | null, end: string | null, sessionMs: number | null): ClipRange | { error: string } {
  const startMs = Number(start);
  const endMs = Number(end);
  if (start === null || end === null || start.trim() === "" || end.trim() === "" || !Number.isInteger(startMs) || !Number.isInteger(endMs)) {
    return { error: "Mark the clip's start and end first." };
  }
  if (startMs < 0) return { error: "The clip can't start before the call does." };
  if (endMs - startMs < CLIP_MIN_MS) return { error: "A clip must be at least one second long." };
  if (endMs - startMs > CLIP_MAX_MS) return { error: "A clip can be at most 10 minutes long. Download the whole call for more." };
  if (sessionMs !== null && startMs >= sessionMs) return { error: "That clip starts after the end of the call." };
  return { startMs, endMs };
}

/** Whether the clip touches any trim still in force (pass activeTrims' result). Touching an edge is not overlapping. */
export function overlapsTrim(range: ClipRange, active: Array<Pick<TrimRow, "start_ms" | "end_ms">>): boolean {
  return active.some((t) => t.start_ms < range.endMs && t.end_ms > range.startMs);
}

const secs = (ms: number) => (ms / 1000).toFixed(3);

/**
 * ffmpeg's arguments: seek on the input (fast, reads by range over https), take the clip's length, drop any video,
 * re-encode to mono MP3 so the cut is exact on any source format (webm/opus, m4a/aac, mp3, wav), write to stdout.
 */
export function ffmpegArgs(inputUrl: string, range: ClipRange): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    "-ss", secs(range.startMs),
    "-i", inputUrl,
    "-t", secs(range.endMs - range.startMs),
    "-vn", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "96k",
    // No ID3 tag and no Xing header: the output is audio frames only, so a cut with no audio in it (past the end of
    // the recording) is empty and fails, instead of passing as a few bytes of header (seen 2026-12-07 with the real ffmpeg).
    "-id3v2_version", "0", "-write_xing", "0",
    "-f", "mp3", "pipe:1",
  ];
}

const stamp = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
};

/** e.g. Acme_call-2026-12-01-clip-3m05s-4m10s.mp3 (name already made filename-safe by the route). */
export function clipFilename(name: string, day: string, range: ClipRange): string {
  return `${name}-${day}-clip-${stamp(range.startMs)}-${stamp(range.endMs)}.mp3`;
}
