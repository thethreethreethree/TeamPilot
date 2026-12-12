-- 0470 — AI fields on deals (Gong gap C-AI-09 "AI Data Extractor / AI Fields"; founder picker 2026-12-13 "Custom AI
-- fields"). Re-runnable.
--
--   · deal_ai_field_sets — the company's own fields, as a list (1 to 10): a stable id, a name, the question the AI
--     answers from the deal's calls, and a type — text, yes/no, number, date or one of a list of choices. One row per
--     change; the latest is the company's list (deal_ai_fields_current). Set by an admin or Sales Coach manager.
--   · deal_ai_field_values — every action on a deal's field, append-only (§3.1): the AI's answer (ai_suggest, with the
--     transcript lines it rests on), a person's value (write), validation, clearing. The current value is the replay of
--     these rows (aiFields.ts replayFields, the same rules as 0373's playbook notes). Unlike 0373, a row names the FIELD
--     by its stable id, not the list's version: adding or renaming a field keeps every deal's answers. Each row also
--     names the type it was written as; a value of another type than the field has now is ignored by the replay, so a
--     field whose type changes starts fresh instead of showing "yes" as a date.
--     Who: anyone who can see the deal (prospects' RLS) writes or clears a value of a field on the company's list now;
--     only the deal's rep or a manager the tree allows validates; the AI's answer is written by the route with the
--     service role after the caller's own client has opened the deal and its calls (0373's split).
-- §3.1.1: a text answer and its cited lines can quote the customer. Erasure renames every deal it reaches (0442
-- rss_erase_sessions, 0409 rss_erase_prospects insert a name event "(erased on request)" with rss.erasure on); a
-- trigger on that event blanks the deal's text values and cites — 0464's reach, so no erasure function is rewritten.
-- Yes/no, number, date and a choice from the company's list are not the customer's words and stay.

create or replace function public.rss_valid_ai_fields(p jsonb) returns boolean
  language sql immutable as $$
  -- case, not and: jsonb "-" and array functions raise on the wrong type, and SQL doesn't promise to test the type first.
  select case when jsonb_typeof(p) <> 'array' then false else
         jsonb_array_length(p) between 1 and 10
     and (select count(distinct e ->> 'id') from jsonb_array_elements(p) e) = jsonb_array_length(p)
     and not exists (
       select 1 from jsonb_array_elements(p) e
        where case when jsonb_typeof(e) <> 'object' then true else
                 (e - 'id' - 'name' - 'question' - 'type' - 'options') <> '{}'::jsonb
              or coalesce(e ->> 'id', '') !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
              or length(btrim(coalesce(e ->> 'name', ''))) not between 1 and 40
              or length(btrim(coalesce(e ->> 'question', ''))) not between 1 and 300
              or coalesce(e ->> 'type', '') not in ('text', 'yes_no', 'number', 'date', 'choice')
              or (e ->> 'type' = 'choice') <> (e ? 'options')
              or (e ? 'options' and not (
                    case when jsonb_typeof(e -> 'options') <> 'array' then false else
                         jsonb_array_length(e -> 'options') between 2 and 12
                     and not exists (select 1 from jsonb_array_elements(e -> 'options') o
                                      where jsonb_typeof(o) <> 'string' or length(btrim(o #>> '{}')) not between 1 and 40)
                     and (select count(distinct lower(btrim(o #>> '{}'))) from jsonb_array_elements(e -> 'options') o) = jsonb_array_length(e -> 'options')
                    end))
              end)
         end
$$;

-- A value in the shape of its type. A choice's membership of the list is checked by the route (the list changes; a
-- value written from an older list stays on record and is shown as no longer on the list).
create or replace function public.rss_valid_ai_field_value(p_type text, v jsonb) returns boolean
  language sql immutable as $$
  select case when jsonb_typeof(v) <> 'object' then false
    when p_type = 'text' then (v - 'text') = '{}'::jsonb and jsonb_typeof(v -> 'text') = 'string' and length(btrim(v ->> 'text')) between 1 and 500
    when p_type = 'yes_no' then (v - 'yes') = '{}'::jsonb and jsonb_typeof(v -> 'yes') = 'boolean'
    when p_type = 'number' then (v - 'number') = '{}'::jsonb and jsonb_typeof(v -> 'number') = 'number'
                                and case when jsonb_typeof(v -> 'number') = 'number' then abs((v ->> 'number')::numeric) <= 1000000000000000 else false end
    when p_type = 'date' then (v - 'date') = '{}'::jsonb and jsonb_typeof(v -> 'date') = 'string'
                              and (v ->> 'date') ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    when p_type = 'choice' then (v - 'choice') = '{}'::jsonb and jsonb_typeof(v -> 'choice') = 'string' and length(btrim(v ->> 'choice')) between 1 and 40
    else false end
$$;

create table if not exists public.deal_ai_field_sets (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  fields jsonb not null check (public.rss_valid_ai_fields(fields)),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists deal_ai_field_sets_idx on public.deal_ai_field_sets (company_id, id desc);

create table if not exists public.deal_ai_field_values (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  prospect_id uuid not null references public.remote_prospects(id),
  field_id text not null check (field_id ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  field_type text not null check (field_type in ('text', 'yes_no', 'number', 'date', 'choice')),
  action text not null check (action in ('ai_suggest', 'write', 'validate', 'clear')),
  value jsonb,
  cites jsonb,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint deal_ai_field_values_shape check (
    ((action in ('ai_suggest', 'write') and value is not null and public.rss_valid_ai_field_value(field_type, value))
      or (action in ('validate', 'clear') and value is null))
    and (cites is null or (action = 'ai_suggest' and jsonb_typeof(cites) = 'array' and jsonb_array_length(cites) <= 6)))
);
create index if not exists deal_ai_field_values_idx on public.deal_ai_field_values (prospect_id, field_id, id);
create index if not exists deal_ai_field_values_company_idx on public.deal_ai_field_values (company_id, prospect_id);

alter table public.deal_ai_field_sets enable row level security;
alter table public.deal_ai_field_values enable row level security;

drop policy if exists deal_ai_field_sets_select on public.deal_ai_field_sets;
create policy deal_ai_field_sets_select on public.deal_ai_field_sets for select to authenticated using (company_id = auth_company_id());
drop policy if exists deal_ai_field_sets_insert on public.deal_ai_field_sets;
create policy deal_ai_field_sets_insert on public.deal_ai_field_sets for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager());

create or replace view public.deal_ai_fields_current with (security_invoker = true) as
select distinct on (s.company_id) s.id, s.company_id, s.fields, s.created_at
from deal_ai_field_sets s order by s.company_id, s.id desc;
revoke all on public.deal_ai_fields_current from public, anon;
grant select on public.deal_ai_fields_current to authenticated, service_role;

drop policy if exists deal_ai_field_values_select on public.deal_ai_field_values;
create policy deal_ai_field_values_select on public.deal_ai_field_values for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from remote_prospects p where p.id = deal_ai_field_values.prospect_id));
drop policy if exists deal_ai_field_values_insert on public.deal_ai_field_values;
create policy deal_ai_field_values_insert on public.deal_ai_field_values for insert to authenticated
  with check (
    company_id = auth_company_id() and actor_id = auth.uid()
    and action in ('write', 'clear', 'validate')
    -- A field on the company's list now, with the type it has now.
    and exists (select 1 from deal_ai_fields_current c, jsonb_array_elements(c.fields) f
                 where c.company_id = auth_company_id() and f ->> 'id' = deal_ai_field_values.field_id and f ->> 'type' = deal_ai_field_values.field_type)
    and exists (select 1 from remote_prospects p where p.id = deal_ai_field_values.prospect_id)
    and (action <> 'validate' or exists (
      select 1 from remote_prospects p where p.id = deal_ai_field_values.prospect_id
         and (p.rep_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(p.rep_id))))));

do $$
declare t text;
begin
  foreach t in array array['deal_ai_field_sets', 'deal_ai_field_values'] loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()))', t);
  end loop;
end $$;
create or replace rule deal_ai_field_sets_no_update as on update to public.deal_ai_field_sets do instead nothing;
create or replace rule deal_ai_field_sets_no_delete as on delete to public.deal_ai_field_sets do instead nothing;
create or replace rule deal_ai_field_values_no_update as on update to public.deal_ai_field_values
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;
create or replace rule deal_ai_field_values_no_delete as on delete to public.deal_ai_field_values
  where coalesce(current_setting('rss.erasure', true), '') <> 'on' do instead nothing;

-- Erasure (§3.1.1): a deal renamed by an erasure step has its text values and cited lines blanked; the rows (which
-- field, who, when, the non-text values) stay. Fires only inside an erasure step and only on erasure's own rename.
create or replace function public.rss_erase_ai_field_values() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('rss.erasure', true), '') = 'on'
     and new.kind = 'name' and new.value ->> 'text' = '(erased on request)' then
    update deal_ai_field_values
       set value = case when field_type = 'text' and value is not null then '{"text": "[erased]"}'::jsonb else value end,
           cites = case when cites is null then null else '[]'::jsonb end
     where company_id = new.company_id and prospect_id = new.prospect_id
       and ((field_type = 'text' and value is not null and value ->> 'text' <> '[erased]') or (cites is not null and cites <> '[]'::jsonb));
  end if;
  return null;
end $$;
revoke all on function public.rss_erase_ai_field_values() from public, anon, authenticated;

drop trigger if exists ai_field_values_erase_deal on public.remote_prospect_events;
create trigger ai_field_values_erase_deal after insert on public.remote_prospect_events
  for each row when (new.kind = 'name') execute function public.rss_erase_ai_field_values();
