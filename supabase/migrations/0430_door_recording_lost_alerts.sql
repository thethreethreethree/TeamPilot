-- 0430 — lost door recording alerts (2026-12-06; founder picker "Reliability alerts first"). Re-runnable.
--
-- WHY. 0429 alerts on a pitch that reached the server and failed. The worst fault of November never reached the server:
-- 18 of 20 iPhone recordings captured nothing (dead mic), and the phone reported each as a doorlog.capture_failed event
-- (capture-diag route, 2026-08-23) — which nobody was told about. This adds the door_recording_lost alert, sent when that
-- report arrives: to the rep and their managers, at most once per rep per local sales day (a bad day must not flood the
-- bell; the first loss is the signal to check the phone). The payload holds the day and the rep's name — no audio, no
-- customer data (there is none: nothing was captured).

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost'
  ));

create unique index if not exists manager_notifications_door_recording_lost_daily
  on manager_notifications (recipient_id, agent_id, (payload ->> 'local_date'))
  where type = 'door_recording_lost';
