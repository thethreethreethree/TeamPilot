-- ═════════════════════════════════════════════════════════════════════════════════════════════
-- 0509 — Coaching plans (gap C-ENAB-40; Gong: "targeted coaching plans", "Alice should review coaching card 04")
-- ═════════════════════════════════════════════════════════════════════════════════════════════
--
--   coaching_plans — a manager's plan for ONE rep: a goal in their words, optionally the ONE rubric item it works on
--     (the same text ids pitch_score_elements and training_scenario_elements use), and the day it should be done by.
--     Never edited (§3.1): a changed plan is a new plan, and the old one is ended.
--   coaching_plan_ends — ending a plan is a row, once per plan. Ending carries no "it worked" verdict: whether the
--     plan worked is read from the rep's scored calls on that item before and after it started (§3.5: consequence,
--     never the manager's or the rep's agreement), computed by the route, never stored.
--
-- Read: the rep their own; a sales-coach manager whose reporting tree holds the rep (rss_tree_allows, 0273). No client
-- write policy: the route writes with the service role after its own checks (manager, tree, rubric item), as 0282's
-- training tables do. MFA as every newer table. The text is about the rep, not a customer, so not in §3.1.1 erasure.
-- Idempotent (A12).
-- ═════════════════════════════════════════════════════════════════════════════════════════════

do $$
begin
  if not exists (select 1 from pg_proc where proname = 'rss_tree_allows') then
    raise exception 'RSS preflight: rss_tree_allows() not found — apply 0273 first';
  end if;
end $$;

create table if not exists public.coaching_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  rep_id uuid not null references public.profiles(id),
  author_id uuid not null references public.profiles(id),
  goal text not null check (char_length(btrim(goal)) between 1 and 500),
  element_id text check (element_id ~ '^[A-Za-z0-9_.]{1,80}$'),
  due_on date not null,
  created_at timestamptz not null default now(),
  constraint coaching_plans_not_self check (rep_id <> author_id)
);
create index if not exists coaching_plans_rep_idx on public.coaching_plans (company_id, rep_id, created_at desc);
alter table public.coaching_plans enable row level security;
drop policy if exists coaching_plans_select on public.coaching_plans;
create policy coaching_plans_select on public.coaching_plans for select to authenticated
  using (company_id = auth_company_id() and (rep_id = auth.uid() or (is_sales_coach_manager() and rss_tree_allows(rep_id))));
drop policy if exists mfa_required on public.coaching_plans;
create policy mfa_required on public.coaching_plans as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule coaching_plans_no_update as on update to public.coaching_plans do instead nothing;
create or replace rule coaching_plans_no_delete as on delete to public.coaching_plans do instead nothing;

create table if not exists public.coaching_plan_ends (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  plan_id uuid not null references public.coaching_plans(id),
  ended_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  constraint coaching_plan_ends_once unique (plan_id)
);
alter table public.coaching_plan_ends enable row level security;
drop policy if exists coaching_plan_ends_select on public.coaching_plan_ends;
create policy coaching_plan_ends_select on public.coaching_plan_ends for select to authenticated
  using (company_id = auth_company_id() and exists (select 1 from public.coaching_plans p where p.id = coaching_plan_ends.plan_id));
drop policy if exists mfa_required on public.coaching_plan_ends;
create policy mfa_required on public.coaching_plan_ends as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));
create or replace rule coaching_plan_ends_no_update as on update to public.coaching_plan_ends do instead nothing;
create or replace rule coaching_plan_ends_no_delete as on delete to public.coaching_plan_ends do instead nothing;
