-- 0541 — customer onboarding tracking (Gong gap C-CS-08 "customer success uses: onboarding"; founder picker 2026-12-16
-- "Build and apply"). Re-runnable.
--
--   · onboarding_step_lists — the company's onboarding steps, in order. The WHOLE list is one row; the latest row is
--     the list (§3.1: a change is a new row, the history stays), as 0371's deal_stage_lists. Set by a company admin or
--     Sales Coach manager (is_sales_coach_manager). No row: the product's default steps (revenue/onboarding.ts).
--   · account_onboarding_events — a step marked done or not done on one customer account. Append-only; the latest row
--     per (account, step) is its state. A step is named by its text (trimmed, case ignored), so renaming a step in the
--     list starts it fresh and keeps the old marks on record. Read and written by whoever can see the account (0381's
--     accounts_select, applied inside these policies as the reader), always as themselves.
-- No customer words: step names and who ticked them. RLS: company; MFA restrictive (0309); append-only rules.

create or replace function public.rss_valid_onboarding_steps(p jsonb) returns boolean
  language sql immutable as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 12
     and not exists (
       select 1 from jsonb_array_elements(p) s
        where jsonb_typeof(s) <> 'string' or length(btrim(s #>> '{}')) not between 1 and 60)
     and (select count(distinct lower(btrim(s #>> '{}'))) from jsonb_array_elements(p) s) = jsonb_array_length(p)
$$;

create table if not exists public.onboarding_step_lists (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  steps jsonb not null check (public.rss_valid_onboarding_steps(steps)),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists onboarding_step_lists_idx on public.onboarding_step_lists (company_id, id desc);

create table if not exists public.account_onboarding_events (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  account_id uuid not null references public.accounts(id),
  step text not null check (length(btrim(step)) between 1 and 60),
  done boolean not null,
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists account_onboarding_events_idx on public.account_onboarding_events (account_id, id desc);
create index if not exists account_onboarding_events_company_idx on public.account_onboarding_events (company_id, id);

alter table public.onboarding_step_lists enable row level security;
alter table public.account_onboarding_events enable row level security;

drop policy if exists onboarding_step_lists_select on public.onboarding_step_lists;
create policy onboarding_step_lists_select on public.onboarding_step_lists for select to authenticated
  using (company_id = auth_company_id());
drop policy if exists onboarding_step_lists_insert on public.onboarding_step_lists;
create policy onboarding_step_lists_insert on public.onboarding_step_lists for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid() and is_sales_coach_manager());

-- The account's own visibility decides (accounts_select runs as the reader inside the subquery).
drop policy if exists account_onboarding_events_select on public.account_onboarding_events;
create policy account_onboarding_events_select on public.account_onboarding_events for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from accounts a where a.id = account_onboarding_events.account_id));
drop policy if exists account_onboarding_events_insert on public.account_onboarding_events;
create policy account_onboarding_events_insert on public.account_onboarding_events for insert to authenticated
  with check (company_id = auth_company_id() and actor_id = auth.uid()
              and exists (select 1 from accounts a where a.id = account_onboarding_events.account_id and a.company_id = auth_company_id()));

do $$
declare t text;
begin
  foreach t in array array['onboarding_step_lists', 'account_onboarding_events'] loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for all to authenticated using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()))', t);
    execute format('create or replace rule %I as on update to public.%I do instead nothing', t || '_no_update', t);
    execute format('create or replace rule %I as on delete to public.%I do instead nothing', t || '_no_delete', t);
  end loop;
end $$;

-- Current state (security_invoker, A30).
create or replace view public.onboarding_step_list_current with (security_invoker = true) as
select distinct on (l.company_id) l.company_id, l.steps, l.actor_id, l.created_at
from onboarding_step_lists l order by l.company_id, l.id desc;
grant select on public.onboarding_step_list_current to authenticated, service_role;

create or replace view public.account_onboarding_current with (security_invoker = true) as
select distinct on (e.account_id, lower(btrim(e.step))) e.id, e.company_id, e.account_id, btrim(e.step) as step, e.done, e.actor_id, e.created_at
from account_onboarding_events e order by e.account_id, lower(btrim(e.step)), e.id desc;
grant select on public.account_onboarding_current to authenticated, service_role;


-- As 0483/0484: the client reads and appends; the append-only rules above stop update and delete.
grant select, insert on public.onboarding_step_lists, public.account_onboarding_events to authenticated;
