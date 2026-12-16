-- 0542 — finance capability checks answer false, never NULL (audit 2026-12-16).
--
-- WHY: fin_can_enter / fin_can_approve / fin_can_manage_periods / fin_can_configure (0116, 0168) were written as
-- `fin_effective_role() in (...)`. For a company member with no finance role, fin_effective_role() is NULL, so the
-- predicate is NULL — not false. Row-level security treats NULL as "no", so the policies were safe. But 51 RPC guards
-- read `if not fin_can_x() then raise ...`, and `not NULL` is NULL, which plpgsql's IF treats as false: the raise never
-- ran. Any signed-in member of a company could approve and pay bills, issue invoices, close periods and change finance
-- settings through the RPCs. Found by the SQL harness claim "AP: ..." (a plain member's fin_approve_bill succeeded).
-- fin_can_view (`is not null`) was always a real boolean and is unchanged.
--
-- FIX: each predicate coalesces to false. Bodies are otherwise identical (0116; 0168's delegation term for approve).
-- Ripple: RLS policies using these behave the same (NULL and false both deny); every RPC guard now refuses a member
-- with no finance role, as it was written to. Idempotent (create or replace).

create or replace function fin_can_enter() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(fin_effective_role() in ('accountant','approver','controller','cfo'), false); $$;

create or replace function fin_can_manage_periods() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(fin_effective_role() in ('controller','cfo'), false); $$;

create or replace function fin_can_configure() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(fin_effective_role() in ('controller','cfo'), false); $$;

create or replace function fin_can_approve() returns boolean
  language sql stable security definer set search_path = public as $$
  select
    -- (a) their own role (0116); false, never NULL, for someone with none
    coalesce(fin_effective_role() in ('approver','controller','cfo'), false)
    or
    -- (b) a live delegation FROM someone who actually holds approval authority (0168, unchanged)
    exists (
      select 1
        from fin_approval_delegations d
        join fin_roles r
          on r.company_id = d.company_id
         and r.user_id    = d.delegator_id
       where d.company_id  = auth_company_id()
         and d.delegate_id = auth.uid()
         and d.revoked_at is null
         and current_date between d.starts_on and d.ends_on
         and r.role in ('approver','controller','cfo')
    );
$$;
