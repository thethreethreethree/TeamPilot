-- 0481 — "is back" alerts (Gong gap C-ENG-50 "re-engaged contact alert"; founder standing go-ahead 2026-12-13).
-- Re-runnable.
--
-- A deal is back when the nightly job last saw it gone quiet (its stored warning snapshot, 0382, held 'gone_quiet' —
-- dealRisk's own verdict, never re-derived) and the customer has since engaged: a call, or a reply logged from another
-- tool (0439's last_reply_at). The nightly revenue job tells the deal's owners in the bell: one in-app alert type,
-- 'deal_back'. The payload carries only the deal id and the moment of the contact that brought it back — never the
-- deal's or customer's name — and the bell links to the deal, whose own access rules decide what the reader sees.
--
-- Once per person per deal per contact: a partial unique index, as 0479 does for renewals. A deal that goes quiet again
-- and comes back later is told again, for the new contact.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due', 'deal_back'
  ));

create unique index if not exists manager_notifications_deal_back_once
  on manager_notifications (recipient_id, (payload ->> 'deal_id'), (payload ->> 'back_at'))
  where type = 'deal_back';
