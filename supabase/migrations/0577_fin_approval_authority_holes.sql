-- 0577 — Approval authority: three holes in who may approve how much, and who may lock a period.
--
-- 1. A delegate could approve without any ceiling. 0168's fin_approval_limit_for returned NULL (= unlimited,
--    per the 0157 triggers) as soon as the user had ANY fin_roles row with a NULL limit. Limits are only set
--    for approvers, so an accountant or viewer has a NULL limit by default. Delegated a 1,000 ceiling, that
--    accountant could approve a 50,000 bill. The user's own row now counts only if their own role approves
--    (approver / controller / cfo); otherwise the ceiling comes from the delegations alone.
-- 2. fin_lock_period guarded with `fin_effective_role() <> 'cfo'`. For a member with no finance role that is
--    NULL <> 'cfo' = NULL, the raise never fired, and any member could lock a closed period (only a CFO can
--    undo it). Same NULL-in-a-guard defect 0542 fixed in the capability checks.
-- 3. fin_approve_po read the PO unlocked and updated it with no status condition, so an approve racing a
--    convert could flip a converted PO back to approved and let it be converted again (two bills, one PO).
--    It also applied no spend limit: an approver with a 1,000 ceiling could commit the company to a
--    1,000,000 PO. It now locks the row, re-checks the status in the update, and applies the same ceiling
--    bills and expense reports already use (0157).
--    Converting a DRAFT PO stays allowed, as 0139 documents; that is a separate product choice.

create or replace function fin_approval_limit_for(p_company uuid, p_user uuid)
returns numeric(19,4)
language plpgsql stable security definer set search_path = public as $$
declare v_own numeric(19,4); v_own_approves boolean := false; v_unlimited boolean; v_max numeric(19,4);
begin
  select approval_limit, role in ('approver','controller','cfo') into v_own, v_own_approves
    from fin_roles where company_id = p_company and user_id = p_user;
  v_own_approves := coalesce(v_own_approves, false);

  -- Their own unlimited ceiling short-circuits everything, but only when their own role approves.
  if v_own_approves and v_own is null then
    return null;
  end if;

  -- Any live delegation from an UNLIMITED approver confers unlimited authority for the window.
  select exists (
    select 1
      from fin_approval_delegations d
      join fin_roles r on r.company_id = d.company_id and r.user_id = d.delegator_id
     where d.company_id  = p_company
       and d.delegate_id = p_user
       and d.revoked_at is null
       and current_date between d.starts_on and d.ends_on
       and r.role in ('approver','controller','cfo')
       and r.approval_limit is null
  ) into v_unlimited;
  if v_unlimited then
    return null;
  end if;

  -- Otherwise the highest finite ceiling available: their own (if their role approves) or a delegator's.
  select max(lim) into v_max from (
    select v_own as lim where v_own_approves
    union all
    select r.approval_limit
      from fin_approval_delegations d
      join fin_roles r on r.company_id = d.company_id and r.user_id = d.delegator_id
     where d.company_id  = p_company
       and d.delegate_id = p_user
       and d.revoked_at is null
       and current_date between d.starts_on and d.ends_on
       and r.role in ('approver','controller','cfo')
  ) s;

  return v_max;   -- NULL: no ceiling found at all; fin_can_approve() is the gate that refuses such a user
end $$;
revoke execute on function fin_approval_limit_for(uuid, uuid) from public, authenticated, anon;

create or replace function fin_lock_period(p_period_id uuid)
returns void language plpgsql
security definer set search_path = public as $$
declare v_status text; v_company uuid;
begin
  if coalesce(fin_effective_role() = 'cfo', false) is not true then
    raise exception 'Only a CFO-level role can lock a period';
  end if;
  select status, company_id into v_status, v_company from fin_periods where id = p_period_id for update;
  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Period not found in your company';
  end if;
  if v_status <> 'closed' then
    raise exception 'Only a CLOSED period can be locked (current: %)', v_status;
  end if;
  update fin_periods set status = 'locked' where id = p_period_id;
end $$;

create or replace function fin_approve_po(p_po_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_status text; v_creator uuid; v_limit numeric(19,4); v_total numeric(19,4);
begin
  if not fin_can_approve() then raise exception 'Not authorized to approve purchase orders'; end if;
  select company_id, status, created_by into v_company, v_status, v_creator
    from fin_purchase_orders where id = p_po_id for update;
  if v_company is null or v_company <> auth_company_id() then raise exception 'PO not found in your company'; end if;
  if v_status <> 'draft' then raise exception 'Only a draft PO can be approved (current: %)', v_status; end if;
  if v_creator = auth.uid() then raise exception 'Segregation of duties: you cannot approve a PO you created'; end if;

  v_limit := fin_approval_limit_for(v_company, auth.uid());
  if v_limit is not null then
    select coalesce(sum(amount + tax_amount), 0) into v_total from fin_po_lines where po_id = p_po_id;
    if v_total > v_limit then
      raise exception 'Approval limit exceeded: PO total % is above your limit of % — escalate to a controller/CFO',
        v_total, v_limit;
    end if;
  end if;

  update fin_purchase_orders set status = 'approved', approved_by = auth.uid()
   where id = p_po_id and status = 'draft';
end $$;
