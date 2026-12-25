-- 0594 — a paid AI run is claimed while it works (sweep 2026-12-25). Re-runnable. 0593's pattern.
--
-- The meeting review (POST /api/coach/meeting-session/[id]/dissect) pays for a batch transcription and an AI review that
-- can take up to five minutes. Its stored review is the cache, but only once it is stored: a second press, a reload or a
-- second tab while the first run was still working found no cache and paid for the whole run again. The route now holds
-- (ai_run, "meeting_dissect:<session id>") in 0567's once_claims while it works and gives it back when it ends; a claim
-- older than the route's time limit is taken as left by a run that died and is cleared first. The key holds an id only.
--
-- The same migration adds call_grant: POST /api/coach/remote/[id]/grants checks for an active grant and then inserts,
-- and call_access_grants has no unique key, so two presses at the same moment both inserted. The route now holds
-- (call_grant, "<session id>:<grantee id>") while it checks and inserts, and gives it back after.
--
-- Nothing here reads or changes any other table, so nothing can block this migration.

alter table public.once_claims drop constraint if exists once_claims_scope_check;
alter table public.once_claims
  add constraint once_claims_scope_check check (scope in ('checklist_review', 'callback_task', 'rep_digest', 'api_upload', 'hide_phrase', 'ai_run', 'call_grant'));
