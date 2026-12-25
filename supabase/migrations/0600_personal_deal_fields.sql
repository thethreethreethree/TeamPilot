-- 0600 — a person's own fields on deals (Gong gap C-DEAL-63, "Add any additional fields you want, they will be visible
-- only to you. Add / Remove Fields"). Re-runnable.
--
--   · personal_deal_field_sets — one person's list of fields (0 to 20): a stable id, a name and a type — text, yes/no,
--     number or date. Append-only: every add or remove is a new row naming the row it replaced (prev_id); the latest row
--     is the person's list (personal_deal_fields_current). Two changes made from the same list can't both land: the
--     second meets the unique (owner, prev_id) index and is told the list changed. A removed field keeps its old values
--     on record; a field added again gets a new id, so they don't come back.
--   · personal_deal_field_values — every value a person set or cleared on a deal's field, append-only. The current value
--     is the latest row per deal, field and type (personal_deal_field_values_live). The type is checked with 0470's
--     rss_valid_ai_field_value, so a value is in the shape of its field.
--   · client_key — the id the browser made for one press. Unique per person, so a press sent again after no answer can
--     never write twice; the route answers "already saved" and the screen reads back whether a press landed by its key.
--   · OWNER ONLY. Every policy is owner_id = auth.uid(): no manager, admin, teammate or reporting tree reaches these rows.
--     A value is also only readable while its owner can still open the deal (prospects' RLS). In the product nothing reads
--     these tables with the service role: not the deal page's other panels, the API, agents, Ask or any AI prompt. The one
--     exception is legal erasure below: its search and the customer data copy read a text value that names the customer.
-- Legal erasure: a text value can name the customer. Erasure reaches it on both paths without opening a new door:
--   - an erased deal: a trigger on the "(erased on request)" rename every erase path already writes (0470's pattern),
--     acting only while rss.erasure is on, blanks that deal's text values to "[erased]";
--   - erasure by name: rss_erasure_brief_matches and rss_erase_brief_mentions are 0598's bodies plus one personal_field
--     branch each (listed, then blanked). Same functions, same single caller, same request checks.
--   Yes/no, number and date values, field names and who set what when stay (the legal-erasure rule, point 3).

create or replace function public.rss_valid_personal_fields(p jsonb) returns boolean
  language sql immutable as $$
  -- case, not and: jsonb "-" and array functions raise on the wrong type (0470's note).
  select case when jsonb_typeof(p) <> 'array' then false else
         jsonb_array_length(p) between 0 and 20
     and (select count(distinct e ->> 'id') from jsonb_array_elements(p) e) = jsonb_array_length(p)
     and not exists (
       select 1 from jsonb_array_elements(p) e
        where case when jsonb_typeof(e) <> 'object' then true else
                 (e - 'id' - 'name' - 'type') <> '{}'::jsonb
              or coalesce(e ->> 'id', '') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
              or length(btrim(coalesce(e ->> 'name', ''))) not between 1 and 40
              or coalesce(e ->> 'type', '') not in ('text', 'yes_no', 'number', 'date')
              end)
         end
$$;

create table if not exists public.personal_deal_field_sets (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  owner_id uuid not null references public.profiles(id),
  prev_id bigint references public.personal_deal_field_sets(id),
  fields jsonb not null,
  client_key uuid not null,
  created_at timestamptz not null default now()
);
-- The checks apart from the table (A12): a table left by an earlier partial run still gets them.
alter table public.personal_deal_field_sets drop constraint if exists personal_deal_field_sets_fields;
alter table public.personal_deal_field_sets add constraint personal_deal_field_sets_fields check (public.rss_valid_personal_fields(fields));
create unique index if not exists personal_deal_field_sets_key on public.personal_deal_field_sets (owner_id, client_key);
create unique index if not exists personal_deal_field_sets_once on public.personal_deal_field_sets (owner_id, coalesce(prev_id, 0));
create index if not exists personal_deal_field_sets_owner_idx on public.personal_deal_field_sets (owner_id, id desc);

create table if not exists public.personal_deal_field_values (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  owner_id uuid not null references public.profiles(id),
  prospect_id uuid not null references public.remote_prospects(id),
  field_id text not null,
  field_type text not null,
  action text not null,
  value jsonb,
  client_key uuid not null,
  created_at timestamptz not null default now()
);
alter table public.personal_deal_field_values drop constraint if exists personal_deal_field_values_shape;
alter table public.personal_deal_field_values add constraint personal_deal_field_values_shape check (
  field_id ~ '^[a-z0-9][a-z0-9_-]{0,39}$'
  and field_type in ('text', 'yes_no', 'number', 'date')
  and ((action = 'write' and value is not null and public.rss_valid_ai_field_value(field_type, value))
    or (action = 'clear' and value is null)));
create unique index if not exists personal_deal_field_values_key on public.personal_deal_field_values (owner_id, client_key);
create index if not exists personal_deal_field_values_idx on public.personal_deal_field_values (owner_id, prospect_id, field_id, id desc);
create index if not exists personal_deal_field_values_deal_idx on public.personal_deal_field_values (company_id, prospect_id);

create or replace view public.personal_deal_fields_current with (security_invoker = true) as
select distinct on (s.owner_id) s.id, s.company_id, s.owner_id, s.fields, s.created_at
from public.personal_deal_field_sets s order by s.owner_id, s.id desc;
revoke all on public.personal_deal_fields_current from public, anon;
grant select on public.personal_deal_fields_current to authenticated;

-- The latest row per deal, field and type: the current value (a clear means empty). Read as the caller.
create or replace view public.personal_deal_field_values_live with (security_invoker = true) as
select distinct on (v.owner_id, v.prospect_id, v.field_id, v.field_type) v.id, v.owner_id, v.prospect_id, v.field_id, v.field_type, v.action, v.value, v.created_at
from public.personal_deal_field_values v
order by v.owner_id, v.prospect_id, v.field_id, v.field_type, v.id desc;
revoke all on public.personal_deal_field_values_live from public, anon;
grant select on public.personal_deal_field_values_live to authenticated;

-- Whether a list row is the caller's own. Read as the definer: a policy on this table can't read this table (recursion);
-- this answers only yes or no, for the caller's own id.
create or replace function public.rss_personal_list_is_mine(p_id bigint) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from personal_deal_field_sets s where s.id = p_id and s.owner_id = auth.uid())
$$;
revoke all on function public.rss_personal_list_is_mine(bigint) from public, anon;
grant execute on function public.rss_personal_list_is_mine(bigint) to authenticated;

alter table public.personal_deal_field_sets enable row level security;
alter table public.personal_deal_field_values enable row level security;

drop policy if exists personal_deal_field_sets_select on public.personal_deal_field_sets;
create policy personal_deal_field_sets_select on public.personal_deal_field_sets for select to authenticated
  using (owner_id = auth.uid() and company_id = auth_company_id());
drop policy if exists personal_deal_field_sets_insert on public.personal_deal_field_sets;
create policy personal_deal_field_sets_insert on public.personal_deal_field_sets for insert to authenticated
  with check (owner_id = auth.uid() and company_id = auth_company_id()
              and (prev_id is null or public.rss_personal_list_is_mine(prev_id)));

drop policy if exists personal_deal_field_values_select on public.personal_deal_field_values;
create policy personal_deal_field_values_select on public.personal_deal_field_values for select to authenticated
  using (owner_id = auth.uid() and company_id = auth_company_id()
         and exists (select 1 from remote_prospects p where p.id = personal_deal_field_values.prospect_id));
drop policy if exists personal_deal_field_values_insert on public.personal_deal_field_values;
create policy personal_deal_field_values_insert on public.personal_deal_field_values for insert to authenticated
  with check (
    owner_id = auth.uid() and company_id = auth_company_id()
    and exists (select 1 from remote_prospects p where p.id = personal_deal_field_values.prospect_id and p.company_id = personal_deal_field_values.company_id)
    -- A field on the owner's own list now, with the type it has now.
    and exists (select 1 from personal_deal_fields_current c, jsonb_array_elements(c.fields) f
                 where c.owner_id = auth.uid() and f ->> 'id' = personal_deal_field_values.field_id and f ->> 'type' = personal_deal_field_values.field_type));

do $$
declare t text;
begin
  foreach t in array array['personal_deal_field_sets', 'personal_deal_field_values'] loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()))', t);
  end loop;
end $$;

create or replace rule personal_deal_field_sets_no_update as on update to public.personal_deal_field_sets do instead nothing;
create or replace rule personal_deal_field_sets_no_delete as on delete to public.personal_deal_field_sets do instead nothing;
create or replace rule personal_deal_field_values_no_update as on update to public.personal_deal_field_values
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;
create or replace rule personal_deal_field_values_no_delete as on delete to public.personal_deal_field_values
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;

-- Erasure of a deal: every erase path renames it "(erased on request)" with rss.erasure on → its text values are blanked.
-- A person naming a deal "(erased on request)" blanks nothing.
create or replace function public.rss_erase_personal_field_values() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and new.kind = 'name' and new.value ->> 'text' = '(erased on request)' then
    update personal_deal_field_values set value = '{"text": "[erased]"}'::jsonb
     where company_id = new.company_id and prospect_id = new.prospect_id
       and field_type = 'text' and value is not null and value ->> 'text' <> '[erased]';
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_personal_field_values() from public, anon, authenticated;
drop trigger if exists personal_field_values_erase_deal on public.remote_prospect_events;
create trigger personal_field_values_erase_deal after insert on public.remote_prospect_events
  for each row when (new.kind = 'name') execute function public.rss_erase_personal_field_values();

-- Erasure by name: 0598's bodies plus the personal_field branch.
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
    union all
    -- 0600: a person's own text field on a deal naming the customer (C-DEAL-63).
    select 'personal_field'::text, pv.id, pv.prospect_id, p.name
      from personal_deal_field_values pv
      left join remote_prospects_current p on p.id = pv.prospect_id
     where pv.company_id = p_company and pv.field_type = 'text' and pv.value is not null
       and pv.value ->> 'text' <> '[erased]' and pv.value ->> 'text' ~* pat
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
  n_personal integer;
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
  -- 0600: a person's own text field naming them — blanked as an erased deal blanks it (above).
  update personal_deal_field_values set value = '{"text": "[erased]"}'::jsonb
   where company_id = p_company and field_type = 'text' and value is not null
     and value ->> 'text' <> '[erased]' and value ->> 'text' ~* pat;
  get diagnostics n_personal = row_count;
  if p_complete then
    insert into erasure_completions (request_id, company_id, sessions_erased, erased_by) values (p_request, p_company, 0, p_by);
  end if;
  perform set_config('rss.erasure', 'off', true);
  return n_deal + n_account + n_notes + n_playbook + n_fields + n_engage + n_todos + n_reports + n_personal;
end $$;

revoke all on function public.rss_erasure_brief_matches(uuid, text, text) from public, anon, authenticated;
grant execute on function public.rss_erasure_brief_matches(uuid, text, text) to service_role;
revoke all on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.rss_erase_brief_mentions(uuid, uuid, text, text, uuid, boolean) to service_role;
