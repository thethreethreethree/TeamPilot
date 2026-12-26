/**
 * The longest any holder of a call's sales_dissect / sales_summary run claim can run, in seconds (review round 45).
 *
 * Two kinds of run hold these keys: a press (the dissect and summarize routes, maxDuration 60) and the post-call
 * generation the server starts itself (finalize, the transcript routes, trim, vocabulary reapply, auto-recover and the
 * backfills, every one maxDuration 300). A claim is cleared as stale by whoever asks next, by that asker's window, so a
 * press that used its own 60 s window cleared a server run's live claim at 120 s and paid for the same run a second
 * time. Every holder now uses this one window, the longest of them. A drift test reads every host's maxDuration.
 */
export const SESSION_RUN_HOLDER_MAX_S = 300;

/**
 * The longest any holder of a call's pitch_score run claim can run, in seconds (review round 50). The press (the
 * pitch-score route, maxDuration 60) and the server's own gradings (finalize, label-transcript, attribute-unlabelled and
 * the pitch-score backfill, every one maxDuration 300) all hold that key, so a stale claim is cleared by this window and
 * a screen holds a busy or stopped score this long. scoreSessionOnce.test.ts reads every holder's maxDuration.
 */
export const PITCH_SCORE_HOLDER_MAX_S = SESSION_RUN_HOLDER_MAX_S;
