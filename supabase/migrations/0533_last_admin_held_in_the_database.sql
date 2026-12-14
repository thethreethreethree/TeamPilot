-- 0533 — A company keeps an admin, held in the database; accepting an invitation is atomic (review 2026-12-14).
-- Re-runnable.
--
-- What was wrong [OBSERVED]:
-- 1. The last-admin rule lived only in removeMember, setMemberRole and accept_invitation (0518), each of which COUNTS
--    the active admins and then WRITES in a separate statement, with no lock. Two admins removing or demoting each
--    other at the same moment both counted 2, both writes landed, and the company was left with no admin.
-- 2. accept_invitation read the invitation without a lock and stamped it unconditionally, so a revoke racing an
--    accept reported "revoked" while the person still joined. And a re-join to the SAME company overwrote the current
--    role with the invitation's: an active admin accepting a stale Member invitation demoted themselves, possibly the
--    company's last admin, with no check.
--
-- What this does:
-- 1. A deferred constraint trigger on profiles. When a row that WAS an active admin of a company stops being one (role,
--    status or company changed, or the row is deleted), it locks that company's row — so two such changes in one
--    company run one after the other — and at commit refuses a result where the company has active members but no
--    active admin. A company with no other active member (a solo admin leaving) is allowed, as before. A company row
--    that no longer exists (the company is being deleted) is skipped. The app checks stay; they give the readable
--    message, and this is the backstop that cannot race.
-- 2. accept_invitation locks the invitation row (for update), and a re-join to the same company by someone still
--    active there keeps their current role. Every other line is 0518's.

create or replace function public.profiles_keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company uuid := OLD.company_id;
begin
  -- Only a row that was an active admin and no longer is one, in that company.
  if v_company is null or OLD.status is distinct from 'active' or not (OLD.role = any (admin_roles())) then
    return null;
  end if;
  if TG_OP = 'UPDATE'
     and NEW.company_id is not distinct from v_company
     and NEW.status = 'active'
     and NEW.role = any (admin_roles()) then
    return null;
  end if;
  -- Serialize admin changes per company: a second change waits here until the first commits, then sees it.
  perform 1 from companies where id = v_company for update;
  if not found then
    return null; -- the company itself is being deleted
  end if;
  if exists (select 1 from profiles where company_id = v_company and status = 'active')
     and not exists (select 1 from profiles where company_id = v_company and status = 'active' and role = any (admin_roles())) then
    raise exception 'A company with active members must keep at least one active admin.'
      using errcode = 'P0410';
  end if;
  return null;
end;
$$;

drop trigger if exists profiles_keep_an_admin on profiles;
create constraint trigger profiles_keep_an_admin
  after update or delete on profiles
  deferrable initially deferred
  for each row execute function public.profiles_keep_an_admin();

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

  -- 0533: locked, so a revoke and an accept can't both win.
  select * into v_invite from team_invitations where code = p_code for update;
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

  -- Attach the user to the company. 0533: someone already active in THIS company keeps their role (a stale invitation
  -- must not demote them).
  insert into profiles (id, company_id, full_name, role, status)
    values (v_user_id, v_company_id, p_full_name, v_invite.role, 'active')
    on conflict (id) do update
      set company_id       = excluded.company_id,
          role             = case when profiles.company_id = excluded.company_id and profiles.status = 'active'
                                  then profiles.role else excluded.role end,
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
