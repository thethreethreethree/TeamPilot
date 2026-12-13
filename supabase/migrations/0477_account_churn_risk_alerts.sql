-- 0477 — churn-risk alerts on customer accounts (Gong gap C-ACCT-07 "churn risk detection and alerts"; founder standing
-- go-ahead 2026-12-13). Re-runnable.
--
-- A customer is an account with a won deal. Its churn risk is its account health (C-ACCT-06) reading At risk — the
-- verdict accountHealth() derives from the newest brief's cited signals, never the model's own opinion. When a newly
-- written brief moves a customer INTO At risk (the brief before it was not At risk), the reps on the account's deals
-- are told in the bell: one in-app alert type, 'account_churn_risk'. The payload carries the account id and when the
-- brief was written — never the account's name or anything a call said, so an erased customer is not re-stored here
-- (§3.1.1); the bell links to the account, whose own access rules decide what the reader sees.
--
-- Once per brief per person: a partial unique index on (recipient, account, brief time), as 0429 does for pitches.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk'
  ));

create unique index if not exists manager_notifications_account_churn_risk_once
  on manager_notifications (recipient_id, (payload ->> 'account_id'), (payload ->> 'brief_at'))
  where type = 'account_churn_risk';
