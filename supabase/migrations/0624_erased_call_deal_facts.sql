-- 0624 — erasing a call keeps two word-free facts a deal's warnings read (2027-01-02; review round 76). Re-runnable.
--
-- A deal's warnings read two facts from its calls' transcripts (rss_deal_signals, 0372/0499): when the customer last
-- spoke on a call (ghosted, cooled), and whether pricing came up (no pricing, the pricing buying signal). An erasure
-- (§3.1.1) deletes the transcript, so an erased call read as one where the customer never spoke and pricing never came
-- up: a deal could turn "ghosted" or "no pricing", count as at risk, and start its at-risk agents, because of an erasure.
-- That the customer spoke on a call, and that pricing came up, are not the customer's words (§3.1.1 point 3 keeps the
-- non-personal facts); the words and their moments are what goes.
--
-- So, while the erasure deletes a call's transcript lines, the call's current version leaves at most two rows here:
-- 'customer_spoke' when a customer line was on it, 'pricing' when a line matched the same pricing words rss_deal_signals
-- reads. No words, no time, no speaker, no version. rss_deal_signals reads them beside the lines.
-- No new door (invariant 38): a statement trigger on the transcript-line delete rss_erase_sessions already runs (0598's
-- pattern), acting only while rss.erasure is on (inside that function). It never sets the flag. Calls erased before this
-- migration left no row.
--
-- Reads: a fact is seen exactly where its call is (the call row through the reader's own RLS, the hidden-call rule as
-- every call table, MFA), so it shows nobody more than the call's transcript showed them before it was erased.

create table if not exists public.erased_call_deal_facts (
  session_id uuid not null references public.coaching_sessions(id) on delete cascade,
  fact text not null check (fact in ('customer_spoke', 'pricing')),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, fact)
);
create index if not exists erased_call_deal_facts_company_idx on public.erased_call_deal_facts (company_id);

alter table public.erased_call_deal_facts enable row level security;
drop policy if exists erased_call_deal_facts_select on public.erased_call_deal_facts;
create policy erased_call_deal_facts_select on public.erased_call_deal_facts for select to authenticated
  using (company_id = auth_company_id()
         and exists (select 1 from public.coaching_sessions s where s.id = erased_call_deal_facts.session_id));
drop policy if exists rss_not_hidden on public.erased_call_deal_facts;
create policy rss_not_hidden on public.erased_call_deal_facts as restrictive for select to authenticated
  using (session_id not in (select public.rss_hidden_calls_for_me()));
drop policy if exists mfa_required on public.erased_call_deal_facts;
create policy mfa_required on public.erased_call_deal_facts as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
revoke all on public.erased_call_deal_facts from public, anon, authenticated;
grant select on public.erased_call_deal_facts to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.erased_call_deal_facts from service_role;
grant select on public.erased_call_deal_facts to service_role;
-- Append-only: no client write policy or grant, and the service role reads only; only the trigger below writes. No rule,
-- so a call's or company's removal cascades.

create or replace function public.rss_keep_erased_deal_facts() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on' then
    -- Each call's current version is its highest among the deleted lines (the delete takes every version at once), its
    -- cut lines left out, as coaching_transcript_segments_current reads it. Not ON CONFLICT: one row per call and fact.
    insert into erased_call_deal_facts (session_id, fact, company_id)
    select x.session_id, x.fact, s.company_id
      from (
        select distinct g.session_id, f.fact
          from gone g
          cross join lateral (values
            (case when g.speaker = 'customer' then 'customer_spoke' end),
            (case when g.text ~* '\m(price|prices|pricing|cost|costs|budget|quote|discount)\M' then 'pricing' end)) f(fact)
         where f.fact is not null
           and g.version = (select max(g2.version) from gone g2 where g2.session_id = g.session_id)
           and not public.rss_line_trimmed(g.session_id, g.spoken_at, g.ended_at)
      ) x
      join coaching_sessions s on s.id = x.session_id
     where not exists (select 1 from erased_call_deal_facts e where e.session_id = x.session_id and e.fact = x.fact);
  end if;
  return null;
end $$;
revoke all on function public.rss_keep_erased_deal_facts() from public, anon, authenticated;
drop trigger if exists rss_keep_erased_deal_facts on public.coaching_transcript_segments;
create trigger rss_keep_erased_deal_facts after delete on public.coaching_transcript_segments
  referencing old table as gone
  for each statement execute function public.rss_keep_erased_deal_facts();

-- 0499's body, with each erased call's facts read beside its transcript lines.
create or replace function public.rss_deal_signals(p_ids uuid[])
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
             and (exists (select 1 from coaching_transcript_segments_current t where t.session_id = c.session_id and t.speaker = 'customer')
                  or exists (select 1 from erased_call_deal_facts f where f.session_id = c.session_id and f.fact = 'customer_spoke'))),
         exists (select 1 from calls c join coaching_transcript_segments_current t on t.session_id = c.session_id
                  where c.prospect_id = d.id and t.text ~* '\m(price|prices|pricing|cost|costs|budget|quote|discount)\M')
           or exists (select 1 from calls c join erased_call_deal_facts f on f.session_id = c.session_id
                       where c.prospect_id = d.id and f.fact = 'pricing'),
         (select max(r.created_at) from stage_runs r where r.prospect_id = d.id and r.label <> r.prev),
         coalesce((select jsonb_agg(jsonb_build_object(
                     'title', cc.title,
                     'role', dc.role,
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
