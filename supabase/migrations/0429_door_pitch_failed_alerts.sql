-- 0429 — door pitch failure alerts (2026-12-06; founder picker "Reliability alerts first"). Re-runnable.
--
-- WHY. Production probes on 2026-12-06 found 22 of 148 door pitches failed to process (Aug–Sep) and nobody was told:
-- Sentry and email are not configured in production, and the in-app bell had no alert for a failed pitch. A failure
-- was found only by reading the database weeks later. This adds one in-app alert type, sent when the pipeline marks a
-- pitch failed (setPitchStatus → notifyDoorPitchFailed): to the rep and to their managers (the same recipients as every
-- other manager alert). The payload carries the pitch id, the rep's name and the curated reason (pitchFailureMessage)
-- — never the household's name or the raw provider error.
--
-- Once per pitch per person: door pitches have no coaching session, so 0242's (recipient, type, session_id) index can't
-- dedupe them (session_id is null); a partial unique index on the pitch id does.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed'
  ));

create unique index if not exists manager_notifications_door_pitch_failed_once
  on manager_notifications (recipient_id, (payload ->> 'pitch_id'))
  where type = 'door_pitch_failed';
