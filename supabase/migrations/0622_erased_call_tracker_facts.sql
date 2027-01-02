-- 0622 — erasing a call keeps the fact that a tracker fired on it (2027-01-02; cross-exam round 75). Re-runnable.
--
-- An erasure (§3.1.1) deletes a call's tracker_hits: each carries the matched words and their moment, the customer's
-- words. But a deal's stage checklist (0482 rss_stage_missing) reads "was this required message heard on one of the
-- deal's calls" from those hits, so erasing a call that heard it reopened the checklist and the stage move it had met
-- was refused. That a tracker fired on a call is not the customer's words (§3.1.1 point 3 keeps the non-personal facts:
-- that a call happened, its scores); only the words and the moment are.
--
-- So, while the erasure runs, each deleted hit on the call's current transcript leaves one row here: which call, which
-- tracker, the company and the rep, nothing else (no words, no time, no version). The checklist reads it with the hits.
-- Adoption and the other readers leave erased calls out (they read erased_at), and read nothing here.
-- No new door (invariant 38): a row trigger on the delete that rss_erase_sessions already runs, acting only while
-- rss.erasure is on (inside that function). It never sets the flag. Calls erased before this migration left no row.

create table if not exists public.erased_call_tracker_facts (
  session_id uuid not null,
  tracker_id uuid not null references public.keyword_trackers(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  rep_id uuid,
  created_at timestamptz not null default now(),
  primary key (session_id, tracker_id)
);
create index if not exists erased_call_tracker_facts_company_idx on public.erased_call_tracker_facts (company_id);

alter table public.erased_call_tracker_facts enable row level security;
drop policy if exists erased_call_tracker_facts_select on public.erased_call_tracker_facts;
create policy erased_call_tracker_facts_select on public.erased_call_tracker_facts for select to authenticated
  using (company_id = auth_company_id() and (rep_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id))));
-- No client write policies: only the trigger below writes, inside an erasure.
drop policy if exists mfa_required on public.erased_call_tracker_facts;
create policy mfa_required on public.erased_call_tracker_facts as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
grant select on public.erased_call_tracker_facts to authenticated;
-- Append-only through RLS (no update or delete policy), with no rule, so a removed tracker's or company's cascade works.

create or replace function public.rss_keep_erased_tracker_fact() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and old.transcript_version = (select max(v.transcript_version) from session_interaction_stats v where v.session_id = old.session_id) then
    -- Not ON CONFLICT: Postgres refuses it on a table with rules (as tracker_hits, 0276). One row per call and tracker.
    insert into erased_call_tracker_facts (session_id, tracker_id, company_id, rep_id)
      select old.session_id, old.tracker_id, old.company_id, old.rep_id
      where not exists (select 1 from erased_call_tracker_facts f where f.session_id = old.session_id and f.tracker_id = old.tracker_id);
  end if;
  return old;
end $$;
revoke all on function public.rss_keep_erased_tracker_fact() from public, anon, authenticated;
drop trigger if exists rss_keep_erased_tracker_fact on public.tracker_hits;
create trigger rss_keep_erased_tracker_fact before delete on public.tracker_hits
  for each row execute function public.rss_keep_erased_tracker_fact();

-- 0482's body, with the facts of erased calls read beside the hits.
create or replace function public.rss_stage_missing(p_prospect uuid, p_label text) returns uuid[]
  language sql stable security definer set search_path = public as $$
  with d as (select p.id, p.company_id from remote_prospects p where p.id = p_prospect),
  st as (
    select s from d, (select l.stages from deal_stage_lists l, d where l.company_id = d.company_id order by l.id desc limit 1) v,
         jsonb_array_elements(v.stages) s
    where coalesce(s ->> 'id', 'name:' || lower(btrim(s ->> 'name'))) = public.rss_stage_key(d.company_id, p_label, now())
    limit 1),
  req as (
    select (r #>> '{}')::uuid as tracker_id
    from st, jsonb_array_elements(case when jsonb_typeof(st.s -> 'requires') = 'array' then st.s -> 'requires' else '[]'::jsonb end) r),
  live as (
    select t.id from req join keyword_trackers t on t.id = req.tracker_id join d on t.company_id = d.company_id where t.active and not coalesce(t.draft, false)),
  heard as (
    select distinct h.tracker_id
    from remote_prospect_calls c
    join tracker_hits h on h.session_id = c.session_id
    where c.prospect_id = p_prospect
      and h.transcript_version = (select max(v.transcript_version) from session_interaction_stats v where v.session_id = h.session_id)
    union
    select f.tracker_id
    from remote_prospect_calls c
    join erased_call_tracker_facts f on f.session_id = c.session_id
    where c.prospect_id = p_prospect)
  select coalesce(array_agg(live.id order by live.id), '{}'::uuid[]) from live where live.id not in (select tracker_id from heard)
$$;
revoke all on function public.rss_stage_missing(uuid, text) from public, anon, authenticated;
grant execute on function public.rss_stage_missing(uuid, text) to service_role;
