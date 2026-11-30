-- 0410 — saved tabs on the accounts list (2026-11-30; revenue plan Phase 12b; Gong F21.1 account boards; founder picker
-- "Account depth"). Re-runnable. The deal board's saved views (0371), for accounts: a person's own named filters (whose,
-- activity level, open deals only, no call lately). Append-only (the latest per name wins; a "removed" row takes one off).
-- No search text is kept (0388's rule: a search is usually a customer's name and would outlive erasure). RLS: your own.
create table if not exists public.account_list_views (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  user_id uuid not null references public.profiles(id),
  name text not null check (length(btrim(name)) between 1 and 40),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object' and length(filters::text) <= 1000 and not (filters ? 'q')),
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists account_list_views_idx on public.account_list_views (user_id, name, id desc);
alter table public.account_list_views enable row level security;
drop policy if exists account_list_views_select on public.account_list_views;
create policy account_list_views_select on public.account_list_views for select to authenticated
  using (company_id = auth_company_id() and user_id = auth.uid());
drop policy if exists account_list_views_insert on public.account_list_views;
create policy account_list_views_insert on public.account_list_views for insert to authenticated
  with check (company_id = auth_company_id() and user_id = auth.uid());
drop policy if exists mfa_required on public.account_list_views;
create policy mfa_required on public.account_list_views as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule account_list_views_no_update as on update to public.account_list_views do instead nothing;
create or replace rule account_list_views_no_delete as on delete to public.account_list_views do instead nothing;

create or replace view public.account_list_views_current with (security_invoker = true) as
select v.* from (
  select distinct on (b.user_id, lower(btrim(b.name))) b.id, b.company_id, b.user_id, btrim(b.name) as name, b.filters, b.removed, b.created_at
  from account_list_views b order by b.user_id, lower(btrim(b.name)), b.id desc
) v where not v.removed;
grant select on public.account_list_views_current to authenticated, service_role;
