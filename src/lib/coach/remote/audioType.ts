/**
 * The only types a call's audio chunk is stored or served as (supervisor round 64). The chunk upload stored whatever
 * Content-Type its caller sent and the live-listen route sent it back, so a chunk sent as image/svg+xml or text/html
 * with a script in it ran as a page on the app's own domain for whoever opened the link. An audio or video WebM, MP4
 * or Ogg type, or the door recorder's audio/aac and audio/mpeg (supervisor round 65), keeps its codecs; anything else is
 * stored and served as audio/webm, which no browser runs. Pure.
 */
const AUDIO_TYPE = /^(?:(?:audio|video)\/(?:webm|mp4|ogg)|audio\/(?:aac|mpeg))(?:\s*;\s*codecs\s*=\s*"?([a-z0-9.,+ -]{1,60})"?)?$/i;
// Picture codecs a video/… recording type may name; only its sound is kept, so they go (supervisor round 65: Media Source
// refuses "audio/webm;codecs=vp8,opus", so the player said the browser couldn't play a call it could).
const VIDEO_CODEC = /^(?:vp0?8|vp0?9|av1|av01(?:\..*)?|avc[13](?:\..*)?|h26[45]|hev1(?:\..*)?|hvc1(?:\..*)?|theora)$/i;

export function safeAudioType(raw: string | null | undefined): string {
  const t = (raw ?? "").trim();
  const m = AUDIO_TYPE.exec(t);
  if (!m) return "audio/webm";
  if (!/^video\//i.test(t)) return t.toLowerCase();
  // A video/… recording type is served as audio/… of the same container, naming only its sound codecs.
  const container = (t.slice(6).split(";")[0] ?? "").trim().toLowerCase();
  const codecs = (m[1] ?? "").split(",").map((c) => c.trim()).filter((c) => c && !VIDEO_CODEC.test(c));
  return codecs.length ? `audio/${container};codecs=${codecs.join(",").toLowerCase()}` : `audio/${container}`;
}
