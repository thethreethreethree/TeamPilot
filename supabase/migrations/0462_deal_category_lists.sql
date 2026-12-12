-- 0462 — a company's own forecast categories (founder picker 2026-12-12 "Company edits its list (Recommended)"; Gong
-- gap C-FCST-06: Commit, Most likely, Best case, Key deals, Must win, Low likelihood, renamed by ops). Re-runnable.
--
--   · deal_category_lists — the company's categories in order, the WHOLE list one row; the latest row is the list
--     (§3.1: a change is a new row, the history stays). As 0371's stage list: set by a company admin or Sales Coach
--     manager (is_sales_coach_manager), read by the company. Each entry is { id, name, maps_to }: `maps_to` is one of
--     the four base categories (commit / best_case / pipeline / omitted), so every forecast sum stays on the four —
--     a company names and splits them, it never changes what they add up to. An id that is a base name must map to
--     that base ("commit" is Commit), so a filter on a base name always means that base.
--   · remote_prospect_events 'forecast_category' may carry `label`: the id of the company entry the person picked.
--     `category` stays the base (the forecast's maths reads only it); a label no longer on the list is shown as its
--     base, never guessed.
-- No customer words: names are the company's own words for its categories, short and set by managers.

create or replace function public.rss_valid_category_list(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 12
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'object'
           or jsonb_typeof(s -> 'id') <> 'string'
           or (s ->> 'id') !~ '^[a-z0-9_-]{1,40}$'
           or jsonb_typeof(s -> 'name') <> 'string'
           or length(btrim(s ->> 'name')) not between 1 and 40
           or coalesce(s ->> 'maps_to', '') not in ('commit', 'best_case', 'pipeline', 'omitted')
           or ((s ->> 'id') in ('commit', 'best_case', 'pipeline', 'omitted') and (s ->> 'id') <> (s ->> 'maps_to'))
           or exists (select 1 from jsonb_object_keys(s) k where k not in ('id', 'name', 'maps_to')))
     and (select count(distinct s ->> 'id') from jsonb_array_elements(p) s) = jsonb_array_length(p)
     and (select count(distinct lower(btrim(s ->> 'name'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
$$;

create table if not exists public.deal_category_lists (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  categories jsonb not null check (public.rss_valid_category_list(categories)),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists deal_category_lists_idx on public.deal_category_lists (company_id, id desc);

alter table public.deal_category_lists enable row level security;
drop policy if exists deal_category_lists_select on public.deal_category_lists;
create policy deal_category_lists_select on public.deal_category_lists for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists deal_category_lists_insert on public.deal_category_lists;
create policy deal_category_lists_insert on public.deal_category_lists for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager());
drop policy if exists mfa_required on public.deal_category_lists;
create policy mfa_required on public.deal_category_lists as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule deal_category_lists_no_update as on update to public.deal_category_lists do instead nothing;
create or replace rule deal_category_lists_no_delete as on delete to public.deal_category_lists do instead nothing;

-- Current state (security_invoker, A30).
create or replace view public.deal_category_list_current with (security_invoker = true) as
select distinct on (l.company_id) l.company_id, l.categories, l.actor_id, l.created_at
from deal_category_lists l order by l.company_id, l.id desc;
grant select on public.deal_category_list_current to authenticated, service_role;

-- The deal's category event may name the company entry picked (`label`), as an id in the same shape as the list's.
alter table public.remote_prospect_events drop constraint if exists remote_prospect_events_forecast_category;
alter table public.remote_prospect_events add constraint remote_prospect_events_forecast_category
  check (kind <> 'forecast_category' or (
    value ->> 'category' in ('commit', 'best_case', 'pipeline', 'omitted')
    and value ->> 'reason' in ('confirmed_timing', 'budget_approved', 'decision_maker_engaged', 'paperwork_started', 'slipped', 'lost_momentum', 'not_this_quarter', 'other')
    and (value ->> 'label' is null or (jsonb_typeof(value -> 'label') = 'string' and (value ->> 'label') ~ '^[a-z0-9_-]{1,40}$'))
    and (value - 'category' - 'reason' - 'label') = '{}'::jsonb
  ));
