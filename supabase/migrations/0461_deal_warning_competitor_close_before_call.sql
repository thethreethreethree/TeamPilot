-- 0461 — two more Gong deal warnings (gap C-DEAL-21 "competitor mentioned"; Gong F20.5 "close date before the next
-- meeting"), from docs/audits/2026-12-12-gong-screenshot-evidence/GAP-STATUS.md. Founder picker 2026-12-12: Deals &
-- forecast first.
--
-- 1. rss_deal_signals also returns `competitors`: each competitor named on the deal's calls and the last time it was
--    named — from each call's LATEST session intel (events kind 'coach.session_intel_generated', the same source as
--    Market, marketRead.ts). Security invoker as before: a call's intel event follows the call's own access (0348), so
--    a caller only sees competitors from calls they may see. Whether that is a warning (and over how many days) is
--    decided in dealRisk.ts, where every rule is tested; the function only returns the facts.
--    The return type changes, so the function is dropped and created again, with its grants as 0372/0446 had them
--    (revoked from PUBLIC, granted to authenticated and service_role).
-- 2. deal_warning_snapshots.reasons accepts the two new warning kinds. Without this the nightly job's insert for any
--    deal carrying one would be refused by the check (0382), and that night's snapshot for the deal lost.
--
-- Holds no customer words: competitor names are company names the intel already lists on Market.

alter table public.deal_warning_snapshots drop constraint if exists deal_warning_snapshots_reasons_check;
alter table public.deal_warning_snapshots add constraint deal_warning_snapshots_reasons_check check (reasons <@ array[
  'no_next_call', 'missed_next_call', 'gone_quiet', 'overdue_todo', 'cooled', 'past_close_date',
  'ghosted', 'few_contacts', 'no_power', 'no_pricing', 'stalled', 'no_amount',
  'competitor_mentioned', 'close_before_next_call']::text[]);

drop function if exists public.rss_deal_signals(uuid[]);
create function public.rss_deal_signals(p_ids uuid[])
returns table (prospect_id uuid, last_two_way_at timestamptz, pricing_mentioned boolean, stage_entered_at timestamptz, contacts jsonb, closed_at timestamptz, competitors jsonb)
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
  ),
  -- Each call's latest intel (newest event wins, as marketRead.ts), then the competitor names it lists.
  intel as (
    select distinct on (c.prospect_id, c.session_id) c.prospect_id, c.started_at, ev.payload -> 'intel' -> 'competitors' as names
      from calls c join events ev on ev.kind = 'coach.session_intel_generated' and ev.subject = 'sales_session:' || c.session_id::text
     order by c.prospect_id, c.session_id, ev.created_at desc, ev.id desc
  ),
  named as (
    select i.prospect_id, btrim(n.value) as name, i.started_at
      from intel i cross join lateral jsonb_array_elements_text(case when jsonb_typeof(i.names) = 'array' then i.names else '[]'::jsonb end) as n(value)
     where length(btrim(n.value)) between 1 and 80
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
           where r.prospect_id = d.id and r.status in ('won', 'lost') and r.status <> r.prev_status),
         -- Case-insensitive per name, at most 20 (the most recent first): enough for a warning and its words.
         coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'at', x.at) order by x.at desc)
                     from (select min(nm.name) as name, max(nm.started_at) as at
                             from named nm where nm.prospect_id = d.id
                            group by lower(nm.name) order by max(nm.started_at) desc limit 20) x), '[]'::jsonb)
    from deals d
$$;
revoke all on function public.rss_deal_signals(uuid[]) from public, anon;
grant execute on function public.rss_deal_signals(uuid[]) to authenticated, service_role;
