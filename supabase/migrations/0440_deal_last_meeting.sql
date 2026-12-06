-- 0440 — a deal's last meeting held (Engage E29b, 2026-12-06; E29 record finding 1). Re-runnable.
--
-- "Booked call date passed, no call since" (dealRisk missed_next_call) needed a linked call on or after the booked
-- date. A meeting held that another tool logged (0438, kind 'meeting_held' — e.g. from a calendar) is that call having
-- happened, so it now clears the warning too. remote_prospects_current gains `last_meeting_at` at the END (0325's
-- pattern), after 0439's last_reply_at. Emails and messages don't clear it: a reply is not the booked call.
create or replace view public.remote_prospects_current with (security_invoker = true) as
select
  p.id, p.company_id, p.rep_id, p.created_at,
  (select e.value ->> 'text' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'name' order by e.id desc limit 1) as name,
  (select e.value ->> 'text' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'organization' order by e.id desc limit 1) as organization,
  coalesce((select e.value ->> 'status' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'stage' order by e.id desc limit 1), 'open') as status,
  (select e.value ->> 'label' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'stage' order by e.id desc limit 1) as stage_label,
  (select (e.value ->> 'amount')::numeric from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'amount' order by e.id desc limit 1) as amount,
  (select e.value ->> 'date' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'next_call' order by e.id desc limit 1) as next_call_date,
  (select max(s.started_at) from remote_prospect_calls c join coaching_sessions s on s.id = c.session_id where c.prospect_id = p.id) as last_call_at,
  (select count(*) from remote_prospect_calls c where c.prospect_id = p.id) as call_count,
  (select e.value ->> 'text' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'source' order by e.id desc limit 1) as source,
  (select e.value ->> 'date' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'close_date' order by e.id desc limit 1) as close_date,
  (select e.value ->> 'time' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'next_call' order by e.id desc limit 1) as next_call_time,
  (select nullif(e.value ->> 'account_id', '')::uuid from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'account' order by e.id desc limit 1) as account_id
  ,(select max(a.occurred_at) from deal_activities a where a.prospect_id = p.id and a.kind in ('email_received', 'message_received', 'meeting_held')) as last_reply_at
  ,(select max(a.occurred_at) from deal_activities a where a.prospect_id = p.id and a.kind = 'meeting_held') as last_meeting_at
from remote_prospects p;
grant select on public.remote_prospects_current to authenticated, service_role;
