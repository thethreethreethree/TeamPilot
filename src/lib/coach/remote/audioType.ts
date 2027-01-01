/**
 * The only types a call's audio chunk is stored or served as (supervisor round 64). The chunk upload stored whatever
 * Content-Type its caller sent and the live-listen route sent it back, so a chunk sent as image/svg+xml or text/html
 * with a script in it ran as a page on the app's own domain for whoever opened the link. An audio or video WebM, MP4
 * or Ogg type keeps its codecs; anything else is stored and served as audio/webm, which no browser runs. Pure.
 */
const AUDIO_TYPE = /^(?:audio|video)\/(webm|mp4|ogg)(?:\s*;\s*codecs\s*=\s*"?[a-z0-9.,+ -]{1,60}"?)?$/i;

export function safeAudioType(raw: string | null | undefined): string {
  const t = (raw ?? "").trim();
  const m = AUDIO_TYPE.exec(t);
  if (!m) return "audio/webm";
  // A video/… recording type is served as audio/… of the same container: only its sound is played here.
  return t.replace(/^video\//i, "audio/").toLowerCase();
}
