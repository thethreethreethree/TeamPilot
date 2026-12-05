/**
 * Must-listen lessons (RSS Phase 24, 2026-12-05; Gong ledger F17.2 "Mandatory watch: no skip, no speed-up"; migration
 * 0428). A lesson pointing at a library call or clip can be marked must-listen: the rep plays it inside the course, at
 * normal speed, without skipping ahead, and the lesson can be marked done only once enough time has passed since they
 * started it to have heard all of it. Each start is a training_lesson_listens row holding the length to listen for.
 *
 * What this proves, honestly: that the rep started the lesson and the time it takes to hear it went by. The player
 * enforces no-skip/no-speed-up in the browser; the server's clock is the part a rep can't fake. It does not prove
 * attention — the screen says "listen in full", not "we checked you listened".
 *
 * The pure rules are here (tested); the item check is in lessonListenServer.ts.
 */

/** The longest must-listen lesson: 2 hours (0428's need_ms check). */
export const MAX_LISTEN_MS = 7_200_000;
/** The shortest: 1 second (0428). */
export const MIN_LISTEN_MS = 1000;
/** Clock slack in the rep's favour: the start row is written before the audio loads, so this only covers rounding. */
export const LISTEN_SLACK_MS = 2000;

/**
 * How long a lesson's item takes to hear, in ms: a clip's own span, else the whole call's AUDIO length (never a
 * wall-clock span, which can be longer than the recording). Null when unknown or outside 1 s – 2 h. Pure.
 */
export function listenNeedMs(args: { clip: { startMs: number; endMs: number } | null; audioSeconds: number | null }): number | null {
  const ms = args.clip ? args.clip.endMs - args.clip.startMs : args.audioSeconds !== null ? Math.round(args.audioSeconds * 1000) : NaN;
  if (!Number.isFinite(ms) || ms < MIN_LISTEN_MS || ms > MAX_LISTEN_MS) return null;
  return ms;
}

/**
 * The verdict the "mark done" route branches on (§2.2): has any start of this lesson been open long enough to hear it?
 * `listens` are this rep's starts of this lesson in this assignment. Pure.
 */
export function listenedThrough(listens: Array<{ need_ms: number; created_at: string }>, now: Date = new Date()): boolean {
  const t = now.getTime();
  return listens.some((l) => {
    const started = Date.parse(l.created_at);
    return Number.isFinite(started) && t - started >= Number(l.need_ms) - LISTEN_SLACK_MS;
  });
}

/** Whole seconds left before a lesson started at `startedAt` can be marked done (0 when it can). Pure. */
export function listenSecondsLeft(needMs: number, startedAt: string, now: Date = new Date()): number {
  const left = needMs - LISTEN_SLACK_MS - (now.getTime() - Date.parse(startedAt));
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

/**
 * The furthest a must-listen player may jump to: no further than what was already heard (plus a second of jitter).
 * Returns where to put the playhead back to, or null when the seek is allowed. Pure — the player's no-skip rule.
 */
export function clampSeek(requested: number, heardUpTo: number): number | null {
  return requested > heardUpTo + 1 ? heardUpTo : null;
}
