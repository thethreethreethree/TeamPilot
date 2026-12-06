-- 0439 — a deal's last reply (Engage E29, 2026-12-06; follows 0438 / Gong F4.7; E28 record finding 1). Re-runnable.
--
-- 0438 lets other tools log emails, messages and meetings on a deal. Deal risk's "gone quiet" looked at calls only, so
-- a deal whose customer replied by email yesterday still read "No call in 21+ days" and the gone-quiet agents fired on
-- it. remote_prospects_current gains `last_reply_at` at the END (0325's pattern): when the customer last answered —
-- an email or message received, or a meeting held — from deal_activities. Outbound email and messages don't count:
-- the rep writing more is not the customer engaging (the same two-way idea as the accounts list's activity, 0375).
-- Read under the caller's RLS like every other column (security_invoker; deal_activities follows the deal's RLS).
-- RE-RUN GUARD (added 2026-12-06, A12). 0440 widens this view with `last_meeting_at`, and `create or replace` cannot remove a
-- column, so replaying this file after it failed ("cannot drop columns from view") and CI's migration audit was red
-- from 23 November on. The view can't be dropped first: policy accounts_select (0370/0381) depends on it. So the
-- definition below is skipped exactly when `last_meeting_at` already exists — which only a later migration can have added, so
-- a first apply always runs it, unchanged.
do $rerun$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'remote_prospects_current' and column_name = 'last_meeting_at') then
    execute $view$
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
from remote_prospects p
$view$;
  end if;
end $rerun$;
grant select on public.remote_prospects_current to authenticated, service_role;
