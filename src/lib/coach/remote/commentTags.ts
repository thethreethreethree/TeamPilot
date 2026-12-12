/**
 * Hashtags in call comments (RSS Phase 15d; Gong F9.8). Pure.
 *
 * A `#tag` in a comment is searchable: search's ?tag= finds the calls whose comments carry it. Nothing new is stored —
 * a comment's current words are its latest revision (0333), or its first body when it has none; a removed comment
 * carries no tags. The same word rules decide what counts as a tag when the comment is shown (its tags become links)
 * and when it is searched, so a link always finds its own comment (§2.2).
 */
const TAG_CHARS = "\\p{L}\\p{N}_\\-";
export const TAG_MAX = 40;
const TAG_RE = new RegExp(`(^|[^${TAG_CHARS}&])#([${TAG_CHARS}]{1,${TAG_MAX}})(?![${TAG_CHARS}])`, "gu");

/** A tag as searched and linked: lower case, no '#'. Null when it isn't one (1-40 letters, digits, '_' or '-'). */
export function cleanTag(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/^#/, "").toLowerCase();
  return new RegExp(`^[${TAG_CHARS}]{1,${TAG_MAX}}$`, "u").test(t) ? t : null;
}

/** Every tag in a text, lower case, each once. */
export function tagsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(TAG_RE)) out.add(m[2]!.toLowerCase());
  return [...out];
}

/** The text in pieces, each tag its own piece — for showing tags as links. */
export function splitTags(text: string): Array<{ text: string; tag?: string }> {
  const parts: Array<{ text: string; tag?: string }> = [];
  let last = 0;
  for (const m of text.matchAll(TAG_RE)) {
    const start = (m.index ?? 0) + m[1]!.length;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: `#${m[2]}`, tag: m[2]!.toLowerCase() });
    last = start + 1 + m[2]!.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * The comments that carry `tag` in their current words: each comment's latest revision decides (removed → nothing); a
 * comment with no revision keeps its first body.
 */
export function commentsWithTag<C extends { id: string; body: string | null }>(
  comments: C[],
  revisions: Array<{ id: number; comment_id: string; body: string | null; removed: boolean }>,
  tag: string,
): C[] {
  const latest = new Map<string, { id: number; body: string | null; removed: boolean }>();
  for (const r of revisions) {
    const had = latest.get(String(r.comment_id));
    if (!had || Number(r.id) > had.id) latest.set(String(r.comment_id), { id: Number(r.id), body: r.body, removed: r.removed === true });
  }
  return comments.filter((c) => {
    const rev = latest.get(String(c.id));
    if (rev?.removed) return false;
    const words = rev ? rev.body : c.body;
    return !!words && tagsIn(words).includes(tag);
  });
}

/** The pitches whose comments carry `tag` (commentsWithTag, keyed by score). */
export function pitchesWithTag(
  comments: Array<{ id: string; pitch_id: string; body: string | null }>,
  revisions: Array<{ id: number; comment_id: string; body: string | null; removed: boolean }>,
  tag: string,
): Set<string> {
  return new Set(commentsWithTag(comments, revisions, tag).map((c) => String(c.pitch_id)));
}
