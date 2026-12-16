-- 0543 — fin_delegate_approval refuses a member with no finance role (audit 2026-12-16, follows 0542).
--
-- WHY: its guard (0168) was `if not (fin_effective_role() in (...))`. With no finance role that test is NULL, and
-- `not NULL` never raised, so a member with no role could record a delegation "from" themselves. It conferred
-- nothing — fin_can_approve re-checks the delegator's real role at use time — but the delegations list then showed
-- authority lent by someone who never had it. Same NULL-in-a-guard defect 0542 fixed in the capability checks.
--
-- FIX: the guard coalesces to false. The body is 0168's verbatim apart from that one line. Idempotent.

create or replace function fin_delegate_approval(
  p_delegate_id uuid, p_starts date, p_ends date, p_reason text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_id uuid;
begin
  v_company := auth_company_id();

  -- §A23: you may only delegate authority you actually hold. Without this, two viewers could delegate to
  -- each other and manufacture an approver out of nothing.
  if not coalesce(fin_effective_role() in ('approver','controller','cfo'), false) then
    raise exception 'You cannot delegate approval authority you do not have';
  end if;
  if p_delegate_id = auth.uid() then
    raise exception 'You cannot delegate to yourself';
  end if;
  if p_ends < p_starts then
    raise exception 'The delegation must end on or after it starts';
  end if;

  insert into fin_approval_delegations (company_id, delegator_id, delegate_id, starts_on, ends_on, reason)
    values (v_company, auth.uid(), p_delegate_id, p_starts, p_ends, p_reason)
    returning id into v_id;
  return v_id;
end $$;

