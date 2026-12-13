-- 0510 — a rep is told when a manager sets them a coaching plan (C-ENAB-40 follow-up to 0509). Without it the plan sat on
-- the Training page until the rep happened to open it. One bell type, 'coaching_plan_set', written by the coaching-plans
-- route after the plan is saved: recipient the rep, agent_id the manager who set it (the bell's "who"), payload the
-- plan id and the goal's first 120 characters — the manager's words about the rep, no customer words.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due', 'deal_back', 'contract_missing', 'contact_changed',
    'session_needs_coaching', 'coaching_plan_set'
  ));
