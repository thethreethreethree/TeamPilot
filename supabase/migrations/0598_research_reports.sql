-- 0598 — research reports on a deal or an account (C-AI-31 Deep Mode, C-AI-11 AI Deep Researcher). Re-runnable.
--
--   · research_reports — one AI research report: a summary, what the buyer said, risks, open questions and suggested next
--     steps, read from the calls AND the record (stage, amount, contacts, logged activities, to-dos). Every point cites
--     a transcript line or a record line (researchReport.ts drops a point with neither). Stored once per basis (the
--     calls at their transcript versions plus a hash of the record it read), so a new call, a corrected transcript or a
--     changed record makes it stale. session_ids, prospect_ids and contact_ids hold what it read, for erasure and for
--     the reader rule (the route shows a report only to someone who can open every call and deal it read). Seen by
--     whoever can see the deal or account; written only by the route with the service role after the caller's own client
--     opened the deal or account, its calls and its record (no insert policy).
--   · §3.1.1: a report quotes and summarises the customer. Its append-only rules yield only to erasure (0285's pattern),
--     and erasure deletes it on every path, without opening a new one:
--       - an erased call: a statement trigger on the transcript-line delete rss_erase_sessions already runs (0488's
--         pattern), acting only while rss.erasure is on;
--       - an erased deal, account or contact: a trigger on the "(erased on request)" rename every erase path already
--         writes (0464 / 0470's pattern), acting only while rss.erasure is on;
--       - erasure by name: rss_erasure_brief_matches and rss_erase_brief_mentions are 0517's bodies plus one
--         research_report branch each (listed, then deleted). Same functions, same single caller, same request checks.

create table if not exists public.research_reports (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  subject text not null,
  prospect_id uuid references public.remote_prospects(id),
  account_id uuid references public.accounts(id),
  basis text not null,
  session_ids uuid[] not null default '{}',
  prospect_ids uuid[] not null default '{}',
  contact_ids uuid[] not null default '{}',
  report jsonb not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.research_reports drop constraint if exists research_reports_subject;
alter table public.research_reports add constraint research_reports_subject check (
  (subject = 'deal' and prospect_id is not null and account_id is null)
  or (subject = 'account' and account_id is not null and prospect_id is null));
alter table public.research_reports drop constraint if exists research_reports_shape;
alter table public.research_reports add constraint research_reports_shape check (
  length(basis) between 1 and 4000
  and cardinality(session_ids) <= 50
  and cardinality(prospect_ids) <= 200
  and cardinality(contact_ids) <= 200
  and jsonb_typeof(report) = 'object');
create unique index if not exists research_reports_once_deal on public.research_reports (prospect_id, basis) where subject = 'deal';
create unique index if not exists research_reports_once_account on public.research_reports (account_id, basis) where subject = 'account';
create index if not exists research_reports_deal_idx on public.research_reports (prospect_id, id desc) where subject = 'deal';
create index if not exists research_reports_account_idx on public.research_reports (account_id, id desc) where subject = 'account';
create index if not exists research_reports_sessions_idx on public.research_reports using gin (session_ids);
create index if not exists research_reports_prospects_idx on public.research_reports using gin (prospect_ids);
create index if not exists research_reports_contacts_idx on public.research_reports using gin (contact_ids);

alter table public.research_reports enable row level security;
drop policy if exists research_reports_select on public.research_reports;
create policy research_reports_select on public.research_reports for select to authenticated
  using (company_id = auth_company_id() and (
    (subject = 'deal' and exists (select 1 from remote_prospects p where p.id = research_reports.prospect_id))
    or (subject = 'account' and exists (select 1 from accounts a where a.id = research_reports.account_id))));
drop policy if exists mfa_required on public.research_reports;
create policy mfa_required on public.research_reports as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule research_reports_no_update as on update to public.research_reports
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;
create or replace rule research_reports_no_delete as on delete to public.research_reports
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;

-- Erasure of a call: its transcript lines are deleted by rss_erase_sessions → every report that read it goes. Once per
-- delete statement (the deleted rows as a transition table), and only while rss.erasure is on (inside that function).
create or replace function public.rss_erase_research_reports_calls() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on' then
    delete from research_reports
     where session_ids && (select coalesce(array_agg(distinct g.session_id), '{}'::uuid[]) from gone g);
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_research_reports_calls() from public, anon, authenticated;
drop trigger if exists research_reports_erase_calls on public.coaching_transcript_segments;
create trigger research_reports_erase_calls after delete on public.coaching_transcript_segments
  referencing old table as gone
  for each statement execute function public.rss_erase_research_reports_calls();

-- Erasure of a deal, account or contact: every erase path renames it "(erased on request)" with rss.erasure on → every
-- report about it, or that read its record, goes. A person naming a deal "(erased on request)" deletes nothing.
create or replace function public.rss_erase_research_reports_named() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and new.kind = 'name' and new.value ->> 'text' = '(erased on request)' then
    -- One branch per table: each table's row has only its own id column.
    if tg_table_name = 'remote_prospect_events' then
      delete from research_reports where company_id = new.company_id and (prospect_id = new.prospect_id or prospect_ids @> array[new.prospect_id]);
    elsif tg_table_name = 'account_events' then
      delete from research_reports where company_id = new.company_id and account_id = new.account_id;
    else
      delete from research_reports where company_id = new.company_id and contact_ids @> array[new.contact_id];
    end if;
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_research_reports_named() from public, anon, authenticated;
drop trigger if exists research_reports_erase_deal on public.remote_prospect_events;
create trigger research_reports_erase_deal after insert on public.remote_prospect_events
  for each row when (new.kind = 'name') execute function public.rss_erase_research_reports_named();
drop trigger if exists research_reports_erase_account on public.account_events;
create trigger research_reports_erase_account after insert on public.account_events
  for each row when (new.kind = 'name') execute function public.rss_erase_research_reports_named();
drop trigger if exists research_reports_erase_contact on public.contact_events;
create trigger research_reports_erase_contact after insert on public.contact_events
  for each row when (new.kind = 'name') execute function public.rss_erase_research_reports_named();

-- Erasure by name: 0517's bodies plus the research_report branch.
create or replace function public.rss_erasure_brief_matches(p_company uuid, p_kind text, p_value text)
returns table (entity text, brief_id bigint, subject_id uuid, subject_name text)
  language plpgsql stable security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
begin
  return query
    select 'deal'::text, b.id, b.prospect_id, p.name
      from deal_briefs b
      left join remote_prospects_current p on p.id = b.prospect_id
     where b.company_id = p_company and b.brief::text ~* pat
    union all
    select 'account'::text, b.id, b.account_id, a.name
      from account_briefs b
      left join accounts_current a on a.id = b.account_id
     where b.company_id = p_company and b.brief::text ~* pat
    union all
    -- 0464: a note naming the customer (not yet blanked).
    select case n.subject when 'deal' then 'deal_note' when 'account' then 'account_note' else 'contact_note' end, n.id, n.subject_id,
           case n.subject when 'deal' then p.name when 'account' then ac.name else ct.name end
      from subject_notes n
      left join remote_prospects_current p on n.subject = 'deal' and p.id = n.subject_id
      left join contacts_current ct on n.subject = 'contact' and ct.id = n.subject_id
      left join accounts_current ac on n.subject = 'account' and ac.id = n.subject_id
     where n.company_id = p_company and n.action = 'write' and n.body <> '[erased]' and n.body ~* pat
    union all
    -- 0516: a playbook note or the AI reviewer's read naming the customer.
    select 'playbook_note'::text, e.id, e.prospect_id, p.name
      from deal_element_notes e
      left join remote_prospects_current p on p.id = e.prospect_id
     where e.company_id = p_company
       and ((e.note is not null and e.note <> '[erased]' and e.note ~* pat)
         or (e.ai is not null and e.ai ->> 'answer' <> '[erased]' and e.ai::text ~* pat))
    union all
    -- 0516: an AI field's text answer, or its cited lines, naming the customer.
    select 'ai_field'::text, v.id, v.prospect_id, p.name
      from deal_ai_field_values v
      left join remote_prospects_current p on p.id = v.prospect_id
     where v.company_id = p_company
       and ((v.field_type = 'text' and v.value is not null and v.value ->> 'text' <> '[erased]' and v.value ->> 'text' ~* pat)
         or (v.cites is not null and v.cites <> '[]'::jsonb and v.cites::text ~* pat))
    union all
    -- 0516: an Engage step note naming the customer.
    select 'engage_note'::text, x.id, en.prospect_id, p.name
      from engage_activities x
      join engage_enrolments en on en.id = x.enrolment_id
      left join remote_prospects_current p on p.id = en.prospect_id
     where x.company_id = p_company and x.note is not null and x.note <> '[erased]' and x.note ~* pat
    union all
    -- 0517: a deal's to-do whose title or description names the customer (not yet blanked).
    select 'deal_todo'::text, rt.id, rt.prospect_id, p.name
      from remote_prospect_tasks rt
      join tasks t on t.id = rt.task_id
      left join remote_prospects_current p on p.id = rt.prospect_id
     where rt.company_id = p_company and t.title <> 'To-do (details erased on request)'
       and (t.title ~* pat or coalesce(t.description, '') ~* pat)
    union all
    -- 0598: a research report on a deal or account naming the customer (C-AI-31 / C-AI-11).
    select 'research_report'::text, r.id, coalesce(r.prospect_id, r.account_id),
           case r.subject when 'deal' then p.name else ac.name end
      from research_reports r
      left join remote_prospects_current p on r.subject = 'deal' and p.id = r.prospect_id
      left join accounts_current ac on r.subject = 'account' and ac.id = r.account_id
     where r.company_id = p_company and r.report::text ~* pat
    order by 1, 2
    limit 500;
end $$;

create or replace function public.rss_erase_brief_mentions(p_company uuid, p_request uuid, p_kind text, p_value text, p_by uuid, p_complete boolean)
returns integer
  language plpgsql security definer set search_path = public as $$
declare
  pat text := public.rss_erasure_text_pattern(p_kind, p_value);
  n_deal integer;
  n_account integer;
  n_notes integer;
  n_playbook integer;
  n_fields integer;
  n_engage integer;
  n_todos integer;
  n_reports integer;
begin
  if not exists (select 1 from erasure_requests q where q.id = p_request and q.company_id = p_company) then
    raise exception 'RSS erasure: request not found for this company';
  end if;
  if exists (select 1 from erasure_completions e where e.request_id = p_request) then
    raise exception 'RSS erasure: this request has already been carried out';
  end if;
  perform set_config('rss.erasure', 'on', true);
  delete from deal_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_deal = row_count;
  delete from account_briefs where company_id = p_company and brief::text ~* pat;
  get diagnostics n_account = row_count;
  -- 0464: notes that name the customer are blanked; the row (who, when) stays.
  update subject_notes set body = '[erased]' where company_id = p_company and action = 'write' and body <> '[erased]' and body ~* pat;
  get diagnostics n_notes = row_count;
  -- 0516: playbook notes and the reviewer's reads naming them — blanked as 0501 blanks them on an erased deal.
  update deal_element_notes
     set note = case when note is null then null else '[erased]' end,
         ai = case when ai is null then null else '{"answer": "[erased]", "cites": []}'::jsonb end
   where company_id = p_company
     and ((note is not null and note <> '[erased]' and note ~* pat)
       or (ai is not null and ai ->> 'answer' <> '[erased]' and ai::text ~* pat));
  get diagnostics n_playbook = row_count;
  -- 0516: AI field text answers and cited lines naming them — blanked as 0470 blanks them on an erased deal.
  update deal_ai_field_values
     set value = case when field_type = 'text' and value is not null then '{"text": "[erased]"}'::jsonb else value end,
         cites = case when cites is null then null else '[]'::jsonb end
   where company_id = p_company
     and ((field_type = 'text' and value is not null and value ->> 'text' <> '[erased]' and value ->> 'text' ~* pat)
       or (cites is not null and cites <> '[]'::jsonb and cites::text ~* pat));
  get diagnostics n_fields = row_count;
  -- 0516: Engage step notes naming them — blanked as 0501 blanks them on an erased deal.
  update engage_activities set note = '[erased]'
   where company_id = p_company and note is not null and note <> '[erased]' and note ~* pat;
  get diagnostics n_engage = row_count;
  -- 0517: a deal's to-dos naming them — blanked as every erase path blanks a to-do (0316 / 0323 / 0501); the to-do,
  -- its status and who made it stay. The 0515 trigger takes the old words out of its events and signals.
  update tasks t set title = 'To-do (details erased on request)', description = null
    from remote_prospect_tasks rt
   where rt.task_id = t.id and rt.company_id = p_company and t.title <> 'To-do (details erased on request)'
     and (t.title ~* pat or coalesce(t.description, '') ~* pat);
  get diagnostics n_todos = row_count;
  -- 0598: research reports naming them are deleted, as a deal or account brief naming them is (above).
  delete from research_reports where company_id = p_company and report::text ~* pat;
  get diagnostics n_reports = row_count;
  if p_complete then
    insert into erasure_completions (request_id, company_id, sessions_erased, erased_by) values (p_request, p_company, 0, p_by);
  end if;
  perform set_config('rss.erasure', 'off', true);
  return n_deal + n_account + n_notes + n_playbook + n_fields + n_engage + n_todos + n_reports;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
revoke all on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) to service_role;
