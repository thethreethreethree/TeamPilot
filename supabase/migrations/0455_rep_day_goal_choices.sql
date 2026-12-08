-- 0455 — a rep sets their own sales goal for today (2026-12-08; founder picker "Rep sets today only"). Re-runnable.
--
-- WHY. A tester on the door app: "Make sure they can edit their goal for the day. Let them click it and set the goal."
-- Until now only a manager set a rep's goal (rep_daily_sales_goal, 0247), standing until changed, or it was derived
-- from the rep's record. The founder chose: the rep may set a goal for TODAY only; tomorrow the manager's (or the
-- derived) goal applies again, and the manager's setting is untouched.
--
-- WHY A NEW TABLE, NOT AN EDIT. rep_day_target freezes the day's target once (PK rep + day, insert-only, 0247) so a
-- target can't drift during the day. A rep's choice is a separate, deliberate fact: each choice is a row here,
-- append-only (§3.1: changing it again adds a row; the latest for the day wins), and the day target is recomputed
-- from it with the day's frozen ratios (dayTargetData.ts). Every choice stays on the record for managers to see.
--
-- WHO. Insert: the rep, for themselves, in their own company, and only for a day within one day of today, so a goal
-- can't be set for some other week (the route sends the rep's local day; ±1 day covers every time zone). Read: the
-- rep, or a same-company admin within the rep's tree — rep_day_target's rule (0274), restated. No update, no delete.

create table if not exists public.rep_day_goal_choices (
  id         uuid primary key default gen_random_uuid(),
  rep_id     uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  local_date date not null,
  sales_goal integer not null check (sales_goal between 1 and 100),
  created_at timestamptz not null default now()
);
create index if not exists rep_day_goal_choices_rep_day_idx on public.rep_day_goal_choices (rep_id, local_date, created_at desc);

alter table public.rep_day_goal_choices enable row level security;

drop policy if exists rep_day_goal_choices_select on public.rep_day_goal_choices;
create policy rep_day_goal_choices_select on public.rep_day_goal_choices for select to authenticated using (
  rep_id = auth.uid()
  or (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.company_id = rep_day_goal_choices.company_id
        and (p.role = any (public.admin_roles()) or p.sales_coach_role = 'admin')
    )
    and public.rss_tree_allows(rep_day_goal_choices.rep_id)
  )
);

drop policy if exists rep_day_goal_choices_insert_own on public.rep_day_goal_choices;
create policy rep_day_goal_choices_insert_own on public.rep_day_goal_choices for insert to authenticated with check (
  rep_id = auth.uid()
  and company_id = public.auth_company_id()
  and local_date between (now() at time zone 'utc')::date - 1 and (now() at time zone 'utc')::date + 1
);

drop policy if exists mfa_required on public.rep_day_goal_choices;
create policy mfa_required on public.rep_day_goal_choices as restrictive for all to authenticated
  using ((select public.rss_mfa_ok())) with check ((select public.rss_mfa_ok()));

-- Append-only (§3.1): a change of mind is a new row.
create or replace rule rep_day_goal_choices_no_update as on update to public.rep_day_goal_choices do instead nothing;
create or replace rule rep_day_goal_choices_no_delete as on delete to public.rep_day_goal_choices do instead nothing;

revoke all on public.rep_day_goal_choices from anon;
grant select, insert on public.rep_day_goal_choices to authenticated;
