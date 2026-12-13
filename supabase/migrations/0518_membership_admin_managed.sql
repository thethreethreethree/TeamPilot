-- 0518 — membership is admin-managed, and joining another company starts clean (outside review 2026-12-14). Re-runnable.
--
-- 1. guard_profile_privileged_columns (0090 → 0272) froze role, company, Sales Coach role, support-agent flag and
--    manager against a signed-in user's own update, but not status or removed_at. The "own profile - update" policy
--    lets a user update their own row, so a removed member with a live session could set status back to 'active' and
--    undo 0458 / 0459. Both are now frozen for 'authenticated' / 'anon'; every legitimate writer (removeMember,
--    add-member, the team import, accept_invitation) runs as the service role or a definer and passes as before.
-- 2. accept_invitation (0114) moved a person from another company keeping what they held there: a Sales Coach admin
--    flag or support-agent flag became powers in the new company, and manager_id pointed into the old one. Moving
--    companies now clears all three (and removed_at). And the team left behind keeps an admin: the only active admin of
--    a company with other active members is refused, with the step to take — the last-admin rule removeMember and
--    setMemberRole already hold. A re-join to the same company keeps its role fields as before.
-- Every other line of both functions is unchanged.

create or replace function public.guard_profile_privileged_columns()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Privileged / definer / service-role writers pass untouched. Only direct
  -- PostgREST end-user requests arrive as 'authenticated' / 'anon'.
  if current_user not in ('authenticated', 'anon') then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    -- A direct end-user insert may only recreate the safe empty shell. role
    -- DEFAULTS to 'CEO', so it must be explicitly null here; is_support_agent is
    -- NOT NULL DEFAULT false, so its safe value is false, not null.
    if NEW.role is not null then
      raise exception 'profiles.role is system-managed; a direct insert may not set it (it defaults to CEO — must be null)';
    end if;
    if NEW.company_id is not null then
      raise exception 'profiles.company_id is system-managed (set via onboarding / invite acceptance), not settable on a direct insert';
    end if;
    if NEW.sales_coach_role is not null then
      raise exception 'profiles.sales_coach_role is admin-managed, not settable on insert';
    end if;
    if NEW.is_support_agent is distinct from false then
      raise exception 'profiles.is_support_agent is admin-managed, not settable on insert';
    end if;
    if NEW.manager_id is not null then
      raise exception 'profiles.manager_id is admin-managed (Team page), not settable on insert';
    end if;
    return NEW;
  end if;

  -- UPDATE: the authz-bearing columns may not CHANGE.
  if NEW.role is distinct from OLD.role then
    raise exception 'profiles.role is system-managed (set via onboarding / invite acceptance), not directly settable';
  end if;
  if NEW.company_id is distinct from OLD.company_id then
    raise exception 'profiles.company_id is system-managed (set via onboarding / invite acceptance), not directly settable';
  end if;
  if NEW.sales_coach_role is distinct from OLD.sales_coach_role then
    raise exception 'profiles.sales_coach_role is admin-managed, not directly settable';
  end if;
  if NEW.is_support_agent is distinct from OLD.is_support_agent then
    raise exception 'profiles.is_support_agent is admin-managed, not directly settable';
  end if;
  if NEW.manager_id is distinct from OLD.manager_id then
    raise exception 'profiles.manager_id is admin-managed (Team page), not directly settable';
  end if;
  -- 0518: membership is admin-managed too. A removed member could otherwise set their own status back to 'active'.
  if NEW.status is distinct from OLD.status then
    raise exception 'profiles.status is admin-managed (Team page / invite acceptance), not directly settable';
  end if;
  if NEW.removed_at is distinct from OLD.removed_at then
    raise exception 'profiles.removed_at is admin-managed, not directly settable';
  end if;

  return NEW;
end $$;

create or replace function public.accept_invitation(p_code text, p_full_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite   team_invitations;
  v_user_id  uuid;
  v_user_email text;
  v_company_id uuid;
  v_cur profiles;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_invite from team_invitations where code = p_code;
  if v_invite.id is null then
    raise exception 'Invitation not found';
  end if;
  if v_invite.accepted_at is not null then
    raise exception 'Invitation already accepted';
  end if;
  if v_invite.revoked_at is not null then
    raise exception 'Invitation revoked';
  end if;
  if v_invite.expires_at < now() then
    raise exception 'Invitation expired';
  end if;

  -- F1 (0114): the invite is FOR a specific email — enforce it. DEFINER runs as the
  -- function owner, which can read auth.users. Exact, case-insensitive match.
  select email into v_user_email from auth.users where id = v_user_id;
  if v_user_email is null
     or lower(trim(v_user_email)) is distinct from lower(trim(v_invite.email)) then
    raise exception 'This invitation was sent to %. Sign in with that email address to accept it.', v_invite.email;
  end if;

  v_company_id := v_invite.company_id;

  v_company_id := v_invite.company_id;

  -- 0518: joining from another company. The person accepting consents to the move, but the team they leave must not
  -- be left with no admin while others remain (the removeMember / setMemberRole rule), and nothing they held THERE —
  -- the Sales Coach role, the support-agent flag, their manager — comes with them into this company.
  select * into v_cur from profiles where id = v_user_id;
  if v_cur.id is not null and v_cur.company_id is not null and v_cur.company_id is distinct from v_company_id
     and v_cur.status = 'active' and v_cur.role = any (admin_roles())
     and exists (select 1 from profiles o where o.company_id = v_cur.company_id and o.id <> v_user_id and o.status = 'active')
     and not exists (select 1 from profiles o where o.company_id = v_cur.company_id and o.id <> v_user_id and o.status = 'active'
                       and o.role = any (admin_roles())) then
    raise exception 'You are the only admin of your current team. Make someone else an admin there first, then accept this invitation.';
  end if;

  -- Attach the user to the company.
  insert into profiles (id, company_id, full_name, role, status)
    values (v_user_id, v_company_id, p_full_name, v_invite.role, 'active')
    on conflict (id) do update
      set company_id       = excluded.company_id,
          role             = excluded.role,
          status           = 'active',
          removed_at       = null,
          sales_coach_role = case when profiles.company_id is distinct from excluded.company_id then null else profiles.sales_coach_role end,
          is_support_agent = case when profiles.company_id is distinct from excluded.company_id then false else profiles.is_support_agent end,
          manager_id       = case when profiles.company_id is distinct from excluded.company_id then null else profiles.manager_id end,
          full_name        = coalesce(profiles.full_name, excluded.full_name);

  -- Stamp the invitation.
  update team_invitations
    set accepted_at = now(),
        accepted_by = v_user_id
    where id = v_invite.id;

  return v_company_id;
end;
$$;
