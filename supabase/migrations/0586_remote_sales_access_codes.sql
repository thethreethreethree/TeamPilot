-- 0586 — Remote-Sales-only access codes (owner request 2026-12-23, after Moses's revisions).
--
-- WHAT. A client who buys only Remote Sales gets an access code whose module is 'remote_sales'. Redeeming it creates
-- their company, makes the redeemer its admin and a Sales Coach admin (Remote Sales membership), and locks the company
-- to Remote Sales: companies.access_module = 'remote_sales'. The middleware lock (0207, src/lib/auth/moduleAccess.ts)
-- then confines every member of that company — the owner and every rep they add — to /dashboard/remote-sales, and
-- every login lands there (src/lib/nav/landing.ts).
--
-- ALSO RESTORES TWO FIXES 0207 DROPPED. 0207 recreated redeem_pilot_code from 0197's text, not 0199's, so production
-- lost (probed 2026-12-24: one `for update` in the live body, no "Provisioning failed"):
--   · F0 — the row lock on the caller's profile, which serializes two concurrent redemptions by the same new user
--     (without it both see no company, both create one, both consume a code);
--   · F4 — the check that the care plan grant hit a row (a missing bootstrap row returned success while C.A.R.E
--     stayed locked).
-- Both are back below, alongside 0207's access_module stamp. Nothing else in the function changes.
--
-- Safe to re-run: the two check constraints are dropped if present and re-added; the function is create-or-replace;
-- grants are re-asserted.

-- ── 1. 'remote_sales' is a code module and a lock ───────────────────────────
alter table public.pilot_codes drop constraint if exists pilot_codes_module_check;
alter table public.pilot_codes
  add constraint pilot_codes_module_check check (module in ('elostate', 'care', 'sales_coach', 'remote_sales'));

alter table public.companies drop constraint if exists companies_access_module_check;
alter table public.companies
  add constraint companies_access_module_check
    check (access_module is null or access_module in ('care', 'sales_coach', 'remote_sales'));

comment on column public.companies.access_module is
  'Module hard-lock: care | sales_coach | remote_sales confine the account to that module subtree (sales_coach also '
  'reaches Remote Sales and Meeting Coach); null = full hub access (complete/elostate or legacy). Set from the '
  'redeemed pilot code (0207, 0586). Enforced by the middleware.';

-- ── 2. The redemption: 0199's body (F0 + F4) + 0207's stamp + remote_sales ─
create or replace function redeem_pilot_code(
  p_code text,
  p_company_name text,
  p_full_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id            uuid := auth.uid();
  v_email              text := auth.jwt() ->> 'email';
  v_code               pilot_codes%rowtype;
  v_company_id         uuid;
  v_existing_company   uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if coalesce(trim(p_company_name), '') = '' then
    raise exception 'Company name is required';
  end if;

  -- F0 (0199): lock the caller's profile row before reading its company_id, so two concurrent redemptions by the same
  -- user serialize; the second then sees the company the first set and raises below.
  select company_id into v_existing_company
    from profiles where id = v_user_id
    for update;
  if v_existing_company is not null then
    raise exception 'This account already belongs to a company';
  end if;

  -- Lock the code row, then validate single-use.
  select * into v_code from pilot_codes
    where code = upper(trim(p_code))
    for update;
  if not found then
    raise exception 'Invalid access code';
  end if;
  if v_code.redeemed_at is not null then
    raise exception 'This access code has already been used';
  end if;

  -- Create the company (0045 triggers fire in-transaction, so care_tenant_config and the rest exist below).
  insert into companies (name)
  values (trim(p_company_name))
  returning id into v_company_id;

  -- Attach the caller as admin (DEFINER is exempt from the 0090/0091 privileged-column guard).
  insert into profiles (id, company_id, full_name, role)
  values (v_user_id, v_company_id, p_full_name, 'admin')
  on conflict (id) do update
    set company_id = excluded.company_id,
        full_name  = coalesce(excluded.full_name, profiles.full_name),
        role       = 'admin';

  -- §3.4 DEVIATION (founder-authorized for pilots): skip the 30-day control window.
  update companies
    set ai_guidance_enabled    = true,
        ai_guidance_enabled_at = now(),
        ai_guidance_unlock_at  = now()
    where id = v_company_id;

  -- Module provisioning.
  if v_code.module in ('care', 'elostate') then
    update care_tenant_config set plan = 'pro' where company_id = v_company_id;
    -- F4 (0199): fail honest instead of silently not unlocking if the bootstrap row is missing.
    if not found then
      raise exception 'Provisioning failed: care_tenant_config missing for the new company';
    end if;
  end if;
  -- Remote Sales membership is Sales Coach membership (isSalesCoachMember): the owner is its admin.
  if v_code.module in ('sales_coach', 'remote_sales', 'elostate') then
    update profiles set sales_coach_role = 'admin' where id = v_user_id;
  end if;

  -- Module hard-lock (0207): a single-module code confines the account; 'elostate' (complete) leaves it null.
  update companies
    set access_module = case v_code.module
                          when 'care' then 'care'
                          when 'sales_coach' then 'sales_coach'
                          when 'remote_sales' then 'remote_sales'
                          else null
                        end
    where id = v_company_id;

  -- Consume the code — tied to the redeeming email and the new company.
  update pilot_codes
    set redeemed_at         = now(),
        redeemed_by_email   = v_email,
        redeemed_company_id  = v_company_id
    where id = v_code.id;

  return jsonb_build_object('company_id', v_company_id, 'module', v_code.module);
end;
$$;

-- The intended grant posture (authenticated only; anon revoked per 0198).
revoke all on function redeem_pilot_code(text, text, text) from public;
revoke execute on function redeem_pilot_code(text, text, text) from anon;
grant execute on function redeem_pilot_code(text, text, text) to authenticated;
