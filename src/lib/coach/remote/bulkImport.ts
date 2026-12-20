/**
 * Importing past call recordings in bulk (C-CI-98).
 *
 * Before this, a past recording came in one call at a time: start a call, open it, upload. A team bringing its old
 * calls over from another tool could not do that for a quarter of recordings. The import makes one call per file,
 * dated when the file was recorded, and saves its audio. It does not transcribe on the spot: the hourly transcript
 * recovery picks up every call that has saved audio and no transcript (transcriptRecoverySweep), and opening a call
 * reads it at once. So an import of twenty files is never twenty transcription charges in one burst.
 *
 * The rules that decide a title and a date are here, pure and tested; the component only runs them.
 */

/** At most this many files in one import. Each is one call; a bigger backlog goes in a few rounds. */
export const MAX_IMPORT_FILES = 20;

/**
 * How far back a call may be dated. Mirrors sessionStartedAt's MAX_BACKDATE_MS (90 days), which the server applies to
 * the same value: a date it would refuse is not offered here, so the rep is told now instead of finding the call dated
 * today. Kept as a mirror, not an import, because that module carries the server's reasoning; the drift guard is the
 * test that checks the two agree.
 */
export const IMPORT_MAX_BACKDATE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The call's title from its file name: no extension, separators as spaces, trimmed to the 200 the server takes. */
export function importTitle(fileName: string): string {
  const base = fileName.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const spaced = base.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return (spaced || "Imported call").slice(0, 200);
}

/**
 * When the call happened, from the file's last-modified time.
 * - inside the last 90 days and not in the future: that moment, as an ISO string;
 * - anything else (unknown, older, ahead of the clock): null, and the call is dated the day it is imported.
 * `tooOld` says which, so the row can say why its date is today.
 */
export function importStartedAt(lastModified: number | undefined, now: Date): { at: string | null; tooOld: boolean } {
  if (typeof lastModified !== "number" || !Number.isFinite(lastModified) || lastModified <= 0) return { at: null, tooOld: false };
  const nowMs = now.getTime();
  if (lastModified > nowMs + 5 * 60 * 1000) return { at: null, tooOld: false };
  if (lastModified < nowMs - IMPORT_MAX_BACKDATE_DAYS * DAY_MS) return { at: null, tooOld: true };
  return { at: new Date(lastModified).toISOString(), tooOld: false };
}

/**
 * The file picker's accept list for a call recording: phone voice memos (.m4a/.caf), Android recorders
 * (.m4a/.amr/.3gp/.ogg/.wav) and the universal ones, on top of the audio/video wildcards, because some mobile pickers
 * filter by extension when a memo has an empty MIME type. One list for the single upload and the import.
 */
export const RECORDING_ACCEPT =
  "audio/*,video/*,.m4a,.m4b,.mp3,.wav,.aac,.amr,.3gp,.3gpp,.ogg,.oga,.caf,.mp4,.webm,.aiff,.flac";

/** A picked file the import will take: audio or video by type, or by extension when the picker gave no type. */
const AUDIO_EXT = /\.(m4a|m4b|mp3|wav|aac|amr|3gp|3gpp|ogg|oga|opus|caf|mp4|mov|webm|aiff|flac)$/i;
export function isImportableRecording(file: { name: string; type: string }): boolean {
  if (file.type) return file.type.startsWith("audio/") || file.type.startsWith("video/");
  return AUDIO_EXT.test(file.name);
}

/** The MIME the server is told: the file's own, or one guessed from its extension (an empty type is common on mobile). */
export function importMimeType(file: { name: string; type: string }): string {
  if (file.type) return file.type;
  const ext = (file.name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();
  const byExt: Record<string, string> = {
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    m4b: "audio/mp4",
    caf: "audio/x-caf",
    aiff: "audio/aiff",
    wav: "audio/wav",
    webm: "audio/webm",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    opus: "audio/ogg",
    aac: "audio/aac",
    flac: "audio/flac",
    mp4: "video/mp4",
    mov: "video/quicktime",
    "3gp": "video/3gpp",
    "3gpp": "video/3gpp",
    amr: "audio/amr",
  };
  return byExt[ext] ?? "audio/webm";
}
