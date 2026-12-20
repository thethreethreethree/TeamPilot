-- A call can be coached without the scoring rubric (founder 2026-12-20).
--
-- A company's first call is often an intro, which the pitch rubric does not describe. The rep marks such a call
-- when starting it; the pitch scorer then refuses it (no score, no points), and the after-call review coaches only
-- from what was said: what went well and what to work on.
--
-- true is every call before this column and every call nobody marks, so existing behaviour is unchanged.
-- Re-runnable: the column is added only when missing, and the comment is replaced.

alter table coaching_sessions add column if not exists rubric_scored boolean not null default true;

comment on column coaching_sessions.rubric_scored is
  'False when the rep started the call as one the scoring rubric does not apply to (an intro, for example). '
  'Such a call gets no pitch score and no points; its review coaches from what was said.';
