-- 0479 — renewal alerts (Gong gap C-ACCT-08 "renewal alert with an AI-drafted email"; founder standing go-ahead
-- 2026-12-13). Re-runnable.
--
-- A renewal is an open deal whose deal type (0476) is 'renewal'; its renewal date is the deal's expected close date
-- (0320). When that date is 30 days away or less, the nightly revenue job tells the deal's owners in the bell: one
-- in-app alert type, 'renewal_due'. The payload carries only the deal id and the close date it was sent for — never
-- the deal's or customer's name — and the bell links to the deal, whose own access rules decide what the reader sees.
-- The email itself is drafted on demand on the deal (nothing is drafted or sent by the nightly job).
--
-- Once per person per deal per close date: a partial unique index, as 0477 does for churn risk. A rep who moves the
-- close date is told again for the new date.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due'
  ));

create unique index if not exists manager_notifications_renewal_due_once
  on manager_notifications (recipient_id, (payload ->> 'deal_id'), (payload ->> 'close_date'))
  where type = 'renewal_due';
