/**
 * C-CI-04: whether a stored call recording is a video file, so the call page plays it as video (faces and slides) and
 * every other recording keeps the audio player. Decided from the stored content type first; a name alone decides only
 * when it can't be audio. `.webm`, `.mp4` and `.3gp` are not trusted from the name: the in-browser recorder stores audio
 * as audio/webm or audio/mp4, and some phones tag a voice memo as video/3gpp.
 */
const AUDIO_EXT = new Set(["mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac", "wma", "amr"]);
const VIDEO_ONLY_EXT = new Set(["mov", "m4v", "mkv", "avi", "wmv", "mpeg", "mpg"]);

/** The lower-case extension of a path or URL (query and fragment ignored); "" when there is none. */
export function recordingExt(pathOrUrl: string): string {
  const bare = pathOrUrl.split(/[?#]/)[0] ?? "";
  const name = bare.slice(bare.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** True when the name alone says audio, so the stored content type need not be read. */
export function plainlyAudio(pathOrUrl: string): boolean {
  return AUDIO_EXT.has(recordingExt(pathOrUrl));
}

/** True when the recording is a video file: a video/* content type, or (no content type known) a video-only name. */
export function isVideoRecording(args: { path: string; contentType: string | null | undefined }): boolean {
  if (plainlyAudio(args.path)) return false;
  const type = (args.contentType ?? "").trim().toLowerCase();
  if (type.startsWith("video/")) return true;
  if (type.startsWith("audio/")) return false;
  return VIDEO_ONLY_EXT.has(recordingExt(args.path));
}
