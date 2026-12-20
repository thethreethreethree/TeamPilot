/**
 * Where a remote session is in processing — DERIVED, because coaching_sessions.status is only
 * active / ended / reviewed (0070) and has no column for the stages (RSS Phase 1 step 4, Gong F6.6).
 *
 * Every input is something that already exists for a real reason (the audio pointer, the transcript, the
 * after-pitch analysis, the pitch score, a recorded failure), so the chip cannot claim a stage the data does not
 * show. PURE, so the order of the checks is tested rather than eyeballed. The labels come from state.ts's
 * STAGE_CHIPS, the one list of what a rep sees.
 *
 * Not modelled here: 'awaiting_outcome'. Whether a phone/video session must have an outcome before processing is
 * an open founder decision (conflicts with the 2026-08-29 "outcome prompt stays skippable" ruling), so the chip
 * neither waits for an outcome nor asks for one.
 */
import { NOT_SCORED_REASONS, type SessionFailureCode, type SessionState } from './state';

export type StageFacts = {
  status: 'active' | 'ended' | 'reviewed';
  hasAudio: boolean;
  segmentCount: number;
  hasAnalysis: boolean;
  scored: boolean;
  /** Most recent recorded failure for the session, if any. */
  failure: SessionFailureCode | null;
  /** False when the rep started the call as one the rubric does not cover (0565). It is never scored, so its
   *  review being saved is its finished state. Absent reads as a scored call. */
  rubricScored?: boolean;
  /** A no-rubric call's coaching (its Dissect) is stored. Read pinned to the company rather than through the
   *  after-pitch row, which a manager cannot read and which most remote calls never get (supervisor 2026-12-20). */
  coached?: boolean;
  /** When the failure above and the coaching were stored (ISO). Given both, coaching clears only a failure recorded
   *  before it: a call coached once and then failed on a later retry still shows that failure (supervisor 2026-12-21). */
  failureAt?: string | null;
  coachedAt?: string | null;
};

/** `notRubric`: finished as a call coached on what was said, deliberately without a rubric score. */
export type Stage = { state: SessionState; failure: SessionFailureCode | null; notRubric?: true; coached?: boolean };

export function remoteStage(f: StageFacts): Stage {
  if (f.status === 'active') return { state: 'live', failure: null };
  if (f.scored) return { state: 'scored', failure: null };
  // A no-rubric call is never scored, so a score can't clear an earlier failure the way it does for a rubric call. Its
  // stored coaching does instead: a timeout that a retry got past is not a failure any more (review 2026-12-21).
  const coachedAfterFailure = !f.failure || !f.failureAt || !f.coachedAt || f.coachedAt > f.failureAt;
  if (f.rubricScored === false && f.coached === true && f.segmentCount > 0 && coachedAfterFailure) {
    return { state: 'not_scored', failure: null, notRubric: true, coached: true };
  }
  if (f.failure) {
    const notScored = (NOT_SCORED_REASONS as readonly string[]).includes(f.failure);
    return { state: notScored ? 'not_scored' : 'failed', failure: f.failure };
  }
  if (f.segmentCount === 0) return { state: f.hasAudio ? 'transcribing' : 'uploading', failure: null };
  // A no-rubric call is finished once it is transcribed: nothing scores it, and its coaching is made when the call
  // is opened. Waiting for an after-pitch row left it on "Analyzing" for good (supervisor 2026-12-20).
  if (f.rubricScored === false) {
    return { state: 'not_scored', failure: null, notRubric: true, coached: f.hasAnalysis || f.coached === true };
  }
  if (!f.hasAnalysis) return { state: 'analyzing', failure: null };
  return { state: 'scoring', failure: null };
}
