-- 0487 — a contact on a deal changed title or left the deal's company (Gong gaps C-DEAL-54 "contact role-change
-- reminder" and C-DEAL-27 "warning: champion left the company"). Re-runnable.
--
-- No enrichment: the change is one a person (or the API) recorded on the contact — a new title, or a move to another
-- account (or off its account). The rep of each OPEN deal the contact is on is told, except whoever made the change;
-- a move counts as leaving only for deals at the account the contact was on.
--
-- One bell type, 'contact_changed'. The payload holds ids and the kind of change only — never the contact's name or
-- title — so a notification stores no customer words and legal erasure (§3.1.1) has nothing in it to remove. Once per
-- person, deal and contact event: the unique index refuses a repeat (23505 is "already told").

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due', 'deal_back', 'contract_missing', 'contact_changed'
  ));

create unique index if not exists manager_notifications_contact_changed_once
  on manager_notifications (recipient_id, (payload ->> 'deal_id'), (payload ->> 'event_id'))
  where type = 'contact_changed';
