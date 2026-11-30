-- 0407 — a company's deal-warning limits (2026-11-30; revenue plan R4; Gong F20.5; gap scan "fix what it caught").
-- Re-runnable.
--
-- R4 said each warning threshold is a company setting with Gong's defaults; the code had them fixed (dealRisk.ts). Now:
-- deal_warning_limits — append-only (§3.1), the latest row is the company's; none = the defaults in dealRisk.ts. Read
-- by anyone in the company (the board, the panel and Ask show warnings at these limits); written by a manager or admin
-- (the same rule as the stage list, 0371), through their own access. Bounds match RISK_LIMIT_BOUNDS.
create table if not exists public.deal_warning_limits (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  quiet_days integer not null check (quiet_days between 1 and 365),
  ghosted_days integer not null check (ghosted_days between 1 and 365),
  min_contacts integer not null check (min_contacts between 1 and 20),
  few_contacts_after_days integer not null check (few_contacts_after_days between 0 and 365),
  close_window_days integer not null check (close_window_days between 1 and 365),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists deal_warning_limits_idx on public.deal_warning_limits (company_id, id desc);
create or replace rule deal_warning_limits_no_update as on update to public.deal_warning_limits do instead nothing;
create or replace rule deal_warning_limits_no_delete as on delete to public.deal_warning_limits do instead nothing;
alter table public.deal_warning_limits enable row level security;
drop policy if exists deal_warning_limits_select on public.deal_warning_limits;
create policy deal_warning_limits_select on public.deal_warning_limits for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists deal_warning_limits_insert on public.deal_warning_limits;
create policy deal_warning_limits_insert on public.deal_warning_limits for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager());
drop policy if exists mfa_required on public.deal_warning_limits;
create policy mfa_required on public.deal_warning_limits as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
