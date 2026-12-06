/**
 * Comments on a call, on the phone (Gong F30.7 "listen to calls with … comments"; the website's Pitch detail, 0259).
 *
 * A manager's comments are written against the call's Pitch Score (recording_comments.pitch_id → pitch_scores, which
 * links to the call by session_id). The website's GET /api/coach/sales-session/pitch-recordings?pitchId= returns them
 * already decided: the database shows a rep only comments sent to them and visible to them (0293), and the route
 * applies edits and removals (0333). The phone shows that answer as it is — it never re-decides which comment counts.
 */
export type CallComment = { id: string; timestampS: number | null; body: string; edited: boolean };

export function commentsPath(pitchId: string): string {
  return `/api/coach/sales-session/pitch-recordings?pitchId=${encodeURIComponent(pitchId)}`;
}

/** The comments in a reply, or null when the reply isn't the shape the route promises (a failure, never "none"). */
export function parseComments(reply: unknown): CallComment[] | null {
  const list = (reply as { comments?: unknown } | null)?.comments;
  if (!Array.isArray(list)) return null;
  return list.flatMap((c) => {
    const r = c as Record<string, unknown>;
    if (typeof r?.id !== 'string' || typeof r.body !== 'string' || !r.body.trim()) return [];
    const t = typeof r.timestampS === 'number' && Number.isFinite(r.timestampS) && r.timestampS >= 0 ? r.timestampS : null;
    return [{ id: r.id, timestampS: t, body: r.body.trim(), edited: r.edited === true }];
  });
}

/** Every score's comments for the call, once each, in the order of the recording (comments with no time last). */
export function mergeComments(lists: CallComment[][]): CallComment[] {
  const byId = new Map<string, CallComment>();
  for (const l of lists) for (const c of l) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => (a.timestampS ?? Infinity) - (b.timestampS ?? Infinity));
}

/** Where in the recording: m:ss. */
export function atLabel(seconds: number | null): string | null {
  if (seconds === null) return null;
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
