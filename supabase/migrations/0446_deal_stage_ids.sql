-- 0446 — a deal's stage is a stage, not a spelling (2026-12-06; Revenue feature menu line 14, docs/ELOSTATE-REVENUE-
-- BUILD-PLAN 03-DATA-MODEL "a deal's stage as a stage id"; Gong F20.1). Re-runnable.
--
-- Until now a deal's stage was the text of its latest stage event, matched to the company's list (0371) by name. So
-- renaming "Discovery" to "Qualify" in the list left every deal saved under "Discovery" outside the list: off its board
-- column, without the stage's stall limit (0372), counted as a separate stage in conversion (13c), and — if the rep then
-- picked "Qualify" — recorded as a stage change that never happened (history, stalled clock, webhook, agents).
--
--   · Each stage in a list may carry an `id` (text, 1–60 chars, once per list). The deal-stages route gives every new
--     stage one and the editor sends it back unchanged on a rename. A stage saved before this (no id) is known by
--     'name:' + its lower-cased name, so a list from before 0446 keeps working and its first rename keeps that key.
--   · rss_stage_key(company, label, at) — WHICH stage a label meant: the id of the stage of that name in the list that was
--     current when the event was written. A label in no list then is known by its name ('name:' + lower-cased label).
--   · rss_stage_label_now(company, label, at) — that stage's name in today's list, or the label as it was written when
--     the stage is no longer on the list (shown as it is, never rewritten — 0371's rule).
--   · Events stay exactly as written (§3.1). Readers resolve: remote_prospects_current.stage_label is the stage's current
--     name; remote_prospect_events_now is the event log with each stage event's label as its stage's current name (every
--     history/conversion reader reads it, so one rename moves the whole history with it); "did the stage change" compares
--     keys (rss_deal_signals' stalled clock, the deal.stage_changed webhook).
-- Production on 2026-12-06 had no stage list and 4 stage events [OBSERVED, read-only count], so nothing moves today.

create or replace function public.rss_valid_stage_list(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 20
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'object'
           or jsonb_typeof(s -> 'name') <> 'string'
           or length(btrim(s ->> 'name')) not between 1 and 60
           or coalesce(s ->> 'kind', '') not in ('open', 'won', 'lost')
           -- 0446: an id, when present, is short text
           or (s ? 'id' and (jsonb_typeof(s -> 'id') <> 'string' or length(s ->> 'id') not between 1 and 60)))
     -- one name once (case and edge spaces ignored), and at least one open stage
     and (select count(distinct lower(btrim(s ->> 'name'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
     and exists (select 1 from jsonb_array_elements(p) s where s ->> 'kind' = 'open')
     -- 0446: one id once (a stage without one is known by its name, already unique above)
     and (select count(distinct s ->> 'id') from jsonb_array_elements(p) s where s ? 'id')
       = (select count(*) from jsonb_array_elements(p) s where s ? 'id')
$$;

create or replace function public.rss_stage_key(p_company uuid, p_label text, p_at timestamptz) returns text
  language sql stable security invoker set search_path = public as $$
  select case when nullif(btrim(p_label), '') is null then null else coalesce(
    (select coalesce(s ->> 'id', 'name:' || lower(btrim(s ->> 'name')))
       from (select l.stages from deal_stage_lists l
              where l.company_id = p_company and l.created_at <= p_at
              order by l.id desc limit 1) v,
            jsonb_array_elements(v.stages) s
      where lower(btrim(s ->> 'name')) = lower(btrim(p_label))
      limit 1),
    'name:' || lower(btrim(p_label))) end
$$;

create or replace function public.rss_stage_label_now(p_company uuid, p_label text, p_at timestamptz) returns text
  language sql stable security invoker set search_path = public as $$
  select case when nullif(btrim(p_label), '') is null then p_label else coalesce(
    (select s ->> 'name'
       from (select l.stages from deal_stage_lists l where l.company_id = p_company order by l.id desc limit 1) v,
            jsonb_array_elements(v.stages) s
      where coalesce(s ->> 'id', 'name:' || lower(btrim(s ->> 'name'))) = public.rss_stage_key(p_company, p_label, p_at)
      limit 1),
    p_label) end
$$;
revoke all on function public.rss_stage_key(uuid, text, timestamptz) from public, anon;
revoke all on function public.rss_stage_label_now(uuid, text, timestamptz) from public, anon;
grant execute on function public.rss_stage_key(uuid, text, timestamptz) to authenticated, service_role;
grant execute on function public.rss_stage_label_now(uuid, text, timestamptz) to authenticated, service_role;

-- The event log as readers should see it: a stage event's label is its stage's name today. Same rows, same columns,
-- same RLS (security_invoker); only `value.label` of a stage event is resolved.
create or replace view public.remote_prospect_events_now with (security_invoker = true) as
select e.id, e.prospect_id, e.company_id, e.kind,
       case when e.kind = 'stage' and nullif(btrim(e.value ->> 'label'), '') is not null
            then jsonb_set(e.value, '{label}', to_jsonb(public.rss_stage_label_now(e.company_id, e.value ->> 'label', e.created_at)))
            else e.value end as value,
       e.actor_id, e.created_at
from remote_prospect_events e;
grant select on public.remote_prospect_events_now to authenticated, service_role;

-- 0440's view, column for column; only stage_label now names the stage as it is called today.
create or replace view public.remote_prospects_current with (security_invoker = true) as
select
  p.id, p.company_id, p.rep_id, p.created_at,
  (select e.value ->> 'text' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'name' order by e.id desc limit 1) as name,
  (select e.value ->> 'text' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'organization' order by e.id desc limit 1) as organization,
  coalesce((select e.value ->> 'status' from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'stage' order by e.id desc limit 1), 'open') as status,
  (select public.rss_stage_label_now(p.company_id, e.value ->> 'label', e.created_at) from remote_prospect_events e where e.prospect_id = p.id and e.kind = 'stage' order by e.id desc limit 1) as stage_label,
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

-- 0375's rss_deal_signals; only stage_runs changes: "entered this stage" compares stage keys, not spellings, so a rename
-- followed by picking the renamed stage does not restart the stalled clock.
create or replace function public.rss_deal_signals(p_ids uuid[])
returns table (prospect_id uuid, last_two_way_at timestamptz, pricing_mentioned boolean, stage_entered_at timestamptz, contacts jsonb, closed_at timestamptz)
  language sql stable security invoker set search_path = public as $$
  with deals as (
    select p.id from remote_prospects p where p.id = any (p_ids)
  ),
  calls as (
    select c.prospect_id, s.id as session_id, s.started_at
      from remote_prospect_calls c join coaching_sessions s on s.id = c.session_id
     where c.prospect_id in (select id from deals)
  ),
  stage_keys as (
    select e.prospect_id, e.id, e.created_at, coalesce(public.rss_stage_key(e.company_id, e.value ->> 'label', e.created_at), '') as label,
           coalesce(e.value ->> 'status', 'open') as status
      from remote_prospect_events e
     where e.kind = 'stage' and e.prospect_id in (select id from deals)
  ),
  stage_runs as (
    select k.prospect_id, k.id, k.created_at, k.label,
           coalesce(lag(k.label) over (partition by k.prospect_id order by k.id), '__none__') as prev,
           k.status,
           coalesce(lag(k.status) over (partition by k.prospect_id order by k.id), 'open') as prev_status
      from stage_keys k
  )
  select d.id,
         (select max(c.started_at) from calls c
           where c.prospect_id = d.id
             and exists (select 1 from coaching_transcript_segments_current t where t.session_id = c.session_id and t.speaker = 'customer')),
         exists (select 1 from calls c join coaching_transcript_segments_current t on t.session_id = c.session_id
                  where c.prospect_id = d.id and t.text ~* '\m(price|prices|pricing|cost|costs|budget|quote|discount)\M'),
         (select max(r.created_at) from stage_runs r where r.prospect_id = d.id and r.label <> r.prev),
         coalesce((select jsonb_agg(jsonb_build_object(
                     'title', cc.title,
                     'last_on_call', (select max(c.started_at) from calls c join call_contacts_current k on k.session_id = c.session_id
                                       where c.prospect_id = d.id and k.contact_id = dc.contact_id and k.linked)))
                     from deal_contacts_current dc join contacts_current cc on cc.id = dc.contact_id
                    where dc.prospect_id = d.id and dc.role <> 'removed'), '[]'::jsonb),
         (select max(r.created_at) from stage_runs r
           where r.prospect_id = d.id and r.status in ('won', 'lost') and r.status <> r.prev_status)
    from deals d
$$;
revoke all on function public.rss_deal_signals(uuid[]) from public, anon;
grant execute on function public.rss_deal_signals(uuid[]) to authenticated, service_role;

-- 0445's deal.stage_changed trigger; "unchanged" now compares stage keys, and fromStage is the previous stage's name today.
create or replace function public.rss_webhook_on_deal_stage() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  prev record;
  rep uuid;
begin
  if new.kind <> 'stage' then
    return new;
  end if;
  begin
    if not exists (select 1 from webhook_endpoints e where e.company_id = new.company_id and e.active and 'deal.stage_changed' = any (e.events)) then
      return new;
    end if;
    select ev.value, ev.created_at into prev from remote_prospect_events ev
      where ev.prospect_id = new.prospect_id and ev.kind = 'stage' and ev.id < new.id
      order by ev.id desc limit 1;
    -- Saved again unchanged is not a change: same status and the same stage (by key, so a renamed stage is the same one).
    if prev.value is not null and (prev.value ->> 'status') is not distinct from (new.value ->> 'status')
       and rss_stage_key(new.company_id, prev.value ->> 'label', prev.created_at)
           is not distinct from rss_stage_key(new.company_id, new.value ->> 'label', new.created_at) then
      return new;
    end if;
    select p.rep_id into rep from remote_prospects p where p.id = new.prospect_id;
    perform rss_webhook_enqueue(new.company_id, 'deal.stage_changed', jsonb_build_object(
      'dealId', new.prospect_id, 'repId', rep,
      'status', new.value ->> 'status', 'stage', nullif(new.value ->> 'label', ''),
      'fromStatus', prev.value ->> 'status',
      'fromStage', nullif(rss_stage_label_now(new.company_id, prev.value ->> 'label', prev.created_at), ''),
      'changedBy', new.actor_id, 'changedAt', new.created_at));
  exception when others then
    raise warning 'rss_webhook_on_deal_stage skipped for deal %: %', new.prospect_id, sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.rss_webhook_on_deal_stage() from public, anon, authenticated;
