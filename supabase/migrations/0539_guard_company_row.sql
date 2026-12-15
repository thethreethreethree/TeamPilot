-- 0539 — The company row is changed by its admins, and the module lock by the server only (review 2026-12-15).
-- Re-runnable.
--
-- WHY. companies' update policy (0095) is tenant-only: `using (id = auth_company_id())`, with no role. Column guards
-- were then added one by one for the columns someone thought of — the §3.4 guidance window (0111), the schedule
-- settings (0226), the forecast due day (0391), the sandbox flag (0397). Every other column stayed writable by ANY
-- member with their own token, straight through PostgREST:
--   · coach_enabled, cycle_started_at, cycle_control_skipped_at/_by/_skip_reason — the Month-1 control window's
--     anchor and override. A rep could backdate the start or record a skip, then switch the Coach on: the §3.4 honest
--     baseline, ended by the person it measures, with no admin involved.
--   · access_module — the pilot hard-lock (0207). A member of a single-module account could clear it and open the
--     whole hub the account did not buy. Not even an admin changes it: the redeemed pilot code decides it.
--   · name, goals, scores, default_theme, llm_provider_preference, sales_coach_monthly_deal_target, …
-- Every app path that writes this table already checks for an admin first (settings, theme default, schedule
-- settings, forecast due day, brain unlock, the Coach toggle panel) or runs as the server (CRM activation, pilot
-- redemption). The one exception is the Sales Coach quota target, set by a Sales Coach manager (sales_coach_role
-- 'admin') who need not be a company admin — kept here, for that one column only.
--
-- SHAPE. One BEFORE UPDATE trigger. The existing column guards stay: they say why, per column, and this adds the
-- floor under them. Service role / SECURITY DEFINER callers pass (current_user is the owner), as in every guard.
-- updated_at is ignored in the comparison (its own trigger sets it).

create or replace function public.guard_company_row()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(OLD) - 'updated_at';
  v_new jsonb := to_jsonb(NEW) - 'updated_at';
begin
  if current_user not in ('authenticated', 'anon') then
    return NEW;
  end if;
  if v_new = v_old then
    return NEW;
  end if;

  -- The module lock comes from the redeemed pilot code, through the server. No signed-in person changes it.
  if NEW.access_module is distinct from OLD.access_module then
    raise exception 'companies.access_module is set from the redeemed access key only'
      using errcode = '42501';
  end if;

  -- A company admin (not removed) may change the company's settings; the column guards above still apply.
  if exists (
    select 1 from profiles p
    where p.id = auth.uid()
      and p.company_id = OLD.id
      and p.status <> 'removed'
      and p.role = any (admin_roles())
  ) then
    return NEW;
  end if;

  -- A Sales Coach manager may change the monthly deal target, and nothing else.
  if (v_new - 'sales_coach_monthly_deal_target') = (v_old - 'sales_coach_monthly_deal_target')
     and exists (
       select 1 from profiles p
       where p.id = auth.uid()
         and p.company_id = OLD.id
         and p.status <> 'removed'
         and p.sales_coach_role = 'admin'
     ) then
    return NEW;
  end if;

  raise exception 'Only a company admin can change the company''s settings'
    using errcode = '42501';
end $$;

comment on function public.guard_company_row() is
  'The floor under the per-column company guards (0539): any change to a companies row by a signed-in person needs a '
  'company admin, except the Sales Coach monthly deal target (a Sales Coach manager). access_module is server-only.';

drop trigger if exists companies_guard_row on public.companies;
create trigger companies_guard_row
  before update on public.companies
  for each row execute function public.guard_company_row();
