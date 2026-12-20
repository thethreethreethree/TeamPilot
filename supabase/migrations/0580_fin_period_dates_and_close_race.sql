-- 0580 — A period's dates can't strand its entries, and closing waits for a posting already under way.
--
-- 1. fin_periods_guard (0530) froze dates only on a period that is no longer open. A controller could
--    PATCH an open period through PostgREST (the 0117 write policy allows it) and move its start from the
--    1st to the 10th, leaving entries dated the 5th outside their own period. The 0530 "entry is inside its
--    period" trigger only fires on entry writes, so nothing objected. A date change is now refused while
--    any entry of that period would fall outside the new range, whoever makes it.
-- 2. Posting read the period's status without a lock, and so did close. A bill approval could insert its
--    entry, a close commit, and then the approval commit: an entry in a period that is now closed, which
--    integrity check 4 also misses (created_at is the transaction start, before closed_at).
--    fin_entries_immutable now reads the period FOR SHARE, so a close (an UPDATE of that row) waits for the
--    posting to finish, and a posting that starts after the close sees it closed. Close and reopen take the
--    row FOR UPDATE before checking its status, as 0577 does for lock.

create or replace function public.fin_periods_guard()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if current_user in ('authenticated', 'anon') and new.status <> 'open' then
      raise exception 'fin_periods: a new period starts open; close or lock it with the period actions' using errcode = '42501';
    end if;
    return new;
  end if;
  if current_user in ('authenticated', 'anon') then
    if new.status is distinct from old.status then
      raise exception 'fin_periods: change a period''s status with close / reopen / lock, not directly' using errcode = '42501';
    end if;
    if old.status <> 'open' and (new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date
        or new.company_id is distinct from old.company_id) then
      raise exception 'fin_periods: a % period''s dates can''t change', old.status using errcode = '42501';
    end if;
  end if;
  if (new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date)
     and exists (select 1 from fin_journal_entries e
                  where e.period_id = new.id
                    and (e.entry_date < new.start_date or e.entry_date > new.end_date)) then
    raise exception 'fin_periods: entries already dated in this period would fall outside % to %; move them first',
      new.start_date, new.end_date using errcode = '23514';
  end if;
  if new.status = 'locked' and old.status is distinct from 'locked' and new.closed_at is null then
    new.closed_at := now();
    new.closed_by := coalesce(new.closed_by, auth.uid());
  end if;
  return new;
end $$;
revoke all on function public.fin_periods_guard() from public, anon, authenticated;

create or replace function fin_entries_immutable()
returns trigger language plpgsql
security definer set search_path = public as $$
declare v_pstatus text; v_check_period uuid;
begin
  -- posted entries are terminal: no update/delete (correct via a reversing entry instead).
  if (TG_OP = 'UPDATE' or TG_OP = 'DELETE') and OLD.status = 'posted' then
    raise exception 'fin: a posted entry is immutable — reverse it, do not edit it';
  end if;
  -- closed/locked period: nothing (insert/update/delete) may touch it. FOR SHARE (0580): a close waits for us.
  v_check_period := coalesce(NEW.period_id, OLD.period_id);
  select status into v_pstatus from fin_periods where id = v_check_period for share;
  if v_pstatus in ('closed','locked') then
    raise exception 'fin: period is % — post corrections into an open period', v_pstatus;
  end if;
  return coalesce(NEW, OLD);
end $$;

create or replace function fin_close_period(p_period_id uuid)
returns void language plpgsql
security definer set search_path = public as $$
declare v_status text; v_company uuid;
begin
  if not fin_can_manage_periods() then
    raise exception 'Not authorized to close periods';
  end if;
  select status, company_id into v_status, v_company from fin_periods where id = p_period_id for update;
  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Period not found in your company';
  end if;
  if v_status <> 'open' then
    raise exception 'Only an OPEN period can be closed (current: %)', v_status;
  end if;
  update fin_periods
    set status = 'closed', closed_by = auth.uid(), closed_at = now()
    where id = p_period_id;
end $$;

create or replace function fin_reopen_period(p_period_id uuid)
returns void language plpgsql
security definer set search_path = public as $$
declare v_status text; v_company uuid;
begin
  if not fin_can_manage_periods() then
    raise exception 'Not authorized to reopen periods';
  end if;
  select status, company_id into v_status, v_company from fin_periods where id = p_period_id for update;
  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Period not found in your company';
  end if;
  if v_status <> 'closed' then
    raise exception 'Only a CLOSED period can be reopened (locked periods need an explicit unlock; current: %)', v_status;
  end if;
  update fin_periods set status = 'open', closed_by = null, closed_at = null where id = p_period_id;
end $$;
