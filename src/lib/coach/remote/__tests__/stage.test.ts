import { describe, it, expect } from 'vitest';
import { remoteStage, type StageFacts } from '../session/stage';

const base: StageFacts = { status: 'ended', hasAudio: true, segmentCount: 10, hasAnalysis: true, scored: false, failure: null };

describe('remoteStage (RSS Phase 1, F6.6)', () => {
  it('walks the stages in order from what exists', () => {
    expect(remoteStage({ ...base, hasAudio: false, segmentCount: 0, hasAnalysis: false }).state).toBe('uploading');
    expect(remoteStage({ ...base, segmentCount: 0, hasAnalysis: false }).state).toBe('transcribing');
    expect(remoteStage({ ...base, hasAnalysis: false }).state).toBe('analyzing');
    expect(remoteStage(base).state).toBe('scoring');
    expect(remoteStage({ ...base, scored: true }).state).toBe('scored');
  });
  it('a live session is live, whatever else exists', () => {
    expect(remoteStage({ ...base, status: 'active', scored: true }).state).toBe('live');
  });
  it('a recorded failure stops the walk and carries its reason; a score outranks an old failure', () => {
    expect(remoteStage({ ...base, failure: 'NO_SPEECH' })).toEqual({ state: 'failed', failure: 'NO_SPEECH' });
    expect(remoteStage({ ...base, failure: 'BELOW_SCORING_FLOOR' })).toEqual({ state: 'not_scored', failure: 'BELOW_SCORING_FLOOR' });
    expect(remoteStage({ ...base, scored: true, failure: 'AI_UNAVAILABLE' })).toEqual({ state: 'scored', failure: null });
  });
  it('a call started without the rubric (0565) finishes once coached, and never waits for a score', () => {
    expect(remoteStage({ ...base, rubricScored: false })).toEqual({ state: 'not_scored', failure: null, notRubric: true, coached: true });
    // Supervisor 2026-12-20: most remote calls never get an after-pitch row, and a manager can't read it, so a
    // transcribed no-rubric call is finished without one, not "Analyzing" forever; `coached` says whether coaching exists.
    expect(remoteStage({ ...base, rubricScored: false, hasAnalysis: false })).toEqual({ state: 'not_scored', failure: null, notRubric: true, coached: false });
    expect(remoteStage({ ...base, rubricScored: false, hasAnalysis: false, coached: true }).coached).toBe(true);
    expect(remoteStage({ ...base, rubricScored: false, segmentCount: 0 }).state).toBe('transcribing');
    expect(remoteStage({ ...base, rubricScored: true, hasAnalysis: false }).state).toBe('analyzing');
    expect(remoteStage({ ...base, rubricScored: false, failure: 'NO_SPEECH' }).state).toBe('failed');
    expect(remoteStage({ ...base, rubricScored: true }).state).toBe('scoring');
  });
  it('a no-rubric call that failed and was then coached is finished, not failed for good (review 2026-12-21)', () => {
    expect(remoteStage({ ...base, rubricScored: false, coached: true, failure: 'TRANSCRIBE_TIMEOUT' })).toEqual({ state: 'not_scored', failure: null, notRubric: true, coached: true });
    expect(remoteStage({ ...base, rubricScored: false, coached: false, failure: 'TRANSCRIBE_TIMEOUT' }).state).toBe('failed');
    // Coaching with no transcript is not a recovery, and a rubric call still needs a score.
    expect(remoteStage({ ...base, rubricScored: false, coached: true, segmentCount: 0, failure: 'NO_SPEECH' }).state).toBe('failed');
    expect(remoteStage({ ...base, rubricScored: true, coached: true, failure: 'AI_UNAVAILABLE' }).state).toBe('failed');
  });
});
