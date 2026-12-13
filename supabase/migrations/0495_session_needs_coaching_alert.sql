-- 0495 — a session scored low tells the rep's managers (Gong gap C-ENAB-14 "manager notified when AI Call Reviewer
-- scores fall below a threshold"), from docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md.
--
-- The line is the rubric's own lowest band, 'needs_coaching' (bands.ts NEEDS_COACHING_BAND, 0–39 points), not a new
-- number: the after-pitch flow banks the points and, when they land in that band, notifies the same managers a strong
-- session does (notify.ts resolveManagers). One bell type, 'session_needs_coaching'. Once per manager and session: the
-- existing unique index on (recipient_id, type, session_id) makes a re-score a no-op. The payload holds the points and
-- the band only — no customer words.

alter table manager_notifications drop constraint if exists manager_notifications_type_check;
alter table manager_notifications
  add constraint manager_notifications_type_check
  check (type in (
    'strong_session', 'deal_closed', 'pitch_score_corrected', 'recording_comment', 'recording_share_requested',
    'pattern_coached', 'pattern_clip_disputed', 'feedback_requested', 'training_attempted', 'call_ready',
    'comment_mention', 'score_disputed', 'dispute_answered', 'call_scored', 'call_access_granted',
    'agent_ran', 'call_needs_voice', 'forecast_due', 'door_pitch_failed', 'door_recording_lost',
    'account_churn_risk', 'renewal_due', 'deal_back', 'contract_missing', 'contact_changed',
    'session_needs_coaching'
  ));
