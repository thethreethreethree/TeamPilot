-- 0601: a person's own deal fields are a list per company (review round 47, C-DEAL-63).
--
-- 0600 made each change to a person's list a new row naming the row it replaced, and kept two changes from one list
-- from both landing with a unique index on (owner_id, coalesce(prev_id, 0)). That index has no company in it. A person
-- who joins another company (accept_invitation moves profiles.company_id) keeps their old company's rows, which RLS then
-- hides, so the new company's first add (prev_id null) met the old company's first row on the same key and was refused
-- as "your fields changed" forever. The list is per company: the index, the "is this list mine" check a new row's
-- prev_id must pass, and the current-list view now all include the company.
--
-- Safe to re-run: the old index is dropped if it exists; the new one has its own name and is created if missing; the
-- function and view are create or replace with the same signature and the same columns.

drop index if exists public.personal_deal_field_sets_once;
create unique index if not exists personal_deal_field_sets_once_per_company
  on public.personal_deal_field_sets (company_id, owner_id, coalesce(prev_id, 0));

-- A new row may name only a list row of the caller's own in the caller's current company: a list in another company is
-- not this list, so chaining off it would join two companies' lists.
create or replace function public.rss_personal_list_is_mine(p_id bigint) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from personal_deal_field_sets s where s.id = p_id and s.owner_id = auth.uid() and s.company_id = auth_company_id())
$$;
revoke all on function public.rss_personal_list_is_mine(bigint) from public, anon;
grant execute on function public.rss_personal_list_is_mine(bigint) to authenticated;

-- The latest list per person per company (RLS already shows only the caller's current company; a reader without RLS
-- now gets one list per company too, never one company's list for another).
create or replace view public.personal_deal_fields_current with (security_invoker = true) as
select distinct on (s.company_id, s.owner_id) s.id, s.company_id, s.owner_id, s.fields, s.created_at
from public.personal_deal_field_sets s order by s.company_id, s.owner_id, s.id desc;
revoke all on public.personal_deal_fields_current from public, anon;
grant select on public.personal_deal_fields_current to authenticated;
