-- 0581 — A delegation from a company admin lends real authority, and only to someone in the company.
--
-- fin_delegate_approval (0543) accepts a delegator whose finance authority comes from fin_effective_role(),
-- which treats a company admin with no fin_roles row as 'cfo' (0292). But the use-time checks,
-- fin_can_approve (0542 branch b) and fin_approval_limit_for (0577), found the delegator through
-- `join fin_roles`. An admin has no such row, so the delegate could approve nothing, with no error, while
-- the delegation list showed authority as lent. The delegator's role is now resolved by the same rule as
-- fin_effective_role: their fin_roles row, else 'cfo' when their profile is an active admin of that company.
-- A CFO has no ceiling, so such a delegation confers an unlimited one, exactly as from a CFO with a row.
-- Separately, a delegation to someone outside the company (or removed) is refused instead of being listed.

create or replace function fin_role_of(p_company uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select fr.role from fin_roles fr where fr.company_id = p_company and fr.user_id = p_user),
    (select case when p.role = any (admin_roles()) then 'cfo' else null end
       from profiles p where p.id = p_user and p.company_id = p_company and p.status <> 'removed')
  );
$$;
revoke execute on function fin_role_of(uuid, uuid) from public, anon, authenticated;

-- The delegators currently lending to p_user, with the role and ceiling each actually holds.
create or replace function fin_live_delegators(p_company uuid, p_user uuid)
returns table (delegator_id uuid, role text, approval_limit numeric(19,4))
language sql stable security definer set search_path = public as $$
  select d.delegator_id, fin_role_of(p_company, d.delegator_id),
         (select r.approval_limit from fin_roles r where r.company_id = p_company and r.user_id = d.delegator_id)
    from fin_approval_delegations d
   where d.company_id  = p_company
     and d.delegate_id = p_user
     and d.revoked_at is null
     and current_date between d.starts_on and d.ends_on;
$$;
revoke execute on function fin_live_delegators(uuid, uuid) from public, anon, authenticated;

create or replace function fin_can_approve() returns boolean
  language sql stable security definer set search_path = public as $$
  select
    -- (a) their own role (0116); false, never NULL, for someone with none
    coalesce(fin_effective_role() in ('approver','controller','cfo'), false)
    or
    -- (b) a live delegation FROM someone who actually holds approval authority (0168; admins count, 0581)
    exists (
      select 1 from fin_live_delegators(auth_company_id(), auth.uid()) l
       where l.role in ('approver','controller','cfo')
    );
$$;

create or replace function fin_approval_limit_for(p_company uuid, p_user uuid)
returns numeric(19,4)
language plpgsql stable security definer set search_path = public as $$
declare v_own numeric(19,4); v_own_approves boolean := false; v_max numeric(19,4);
begin
  select approval_limit, role in ('approver','controller','cfo') into v_own, v_own_approves
    from fin_roles where company_id = p_company and user_id = p_user;
  v_own_approves := coalesce(v_own_approves, false);

  -- Their own unlimited ceiling short-circuits everything, but only when their own role approves (0577).
  if v_own_approves and v_own is null then
    return null;
  end if;

  -- A live delegation from an unlimited approver confers unlimited authority for the window.
  if exists (select 1 from fin_live_delegators(p_company, p_user) l
              where l.role in ('approver','controller','cfo') and l.approval_limit is null) then
    return null;
  end if;

  -- Otherwise the highest finite ceiling available: their own (if their role approves) or a delegator's.
  select max(lim) into v_max from (
    select v_own as lim where v_own_approves
    union all
    select l.approval_limit from fin_live_delegators(p_company, p_user) l
     where l.role in ('approver','controller','cfo')
  ) s;

  return v_max;   -- NULL: no ceiling found at all; fin_can_approve() is the gate that refuses such a user
end $$;
revoke execute on function fin_approval_limit_for(uuid, uuid) from public, authenticated, anon;

create or replace function fin_delegate_approval(
  p_delegate_id uuid, p_starts date, p_ends date, p_reason text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_id uuid;
begin
  v_company := auth_company_id();

  -- (0543) you may only delegate authority you actually hold. Without this, two viewers could delegate to
  -- each other and manufacture an approver out of nothing.
  if not coalesce(fin_effective_role() in ('approver','controller','cfo'), false) then
    raise exception 'You cannot delegate approval authority you do not have';
  end if;
  if p_delegate_id = auth.uid() then
    raise exception 'You cannot delegate to yourself';
  end if;
  if not exists (select 1 from profiles p where p.id = p_delegate_id and p.company_id = v_company and p.status <> 'removed') then
    raise exception 'You can only delegate to someone in your company';
  end if;
  if p_ends < p_starts then
    raise exception 'The delegation must end on or after it starts';
  end if;

  insert into fin_approval_delegations (company_id, delegator_id, delegate_id, starts_on, ends_on, reason)
    values (v_company, auth.uid(), p_delegate_id, p_starts, p_ends, p_reason)
    returning id into v_id;
  return v_id;
end $$;
