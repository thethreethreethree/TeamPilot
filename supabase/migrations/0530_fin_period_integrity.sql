-- 0530 — Finance period integrity (review 2026-12-14).
--
-- What was wrong [OBSERVED in the migrations]:
--   1. The closed-period gate (fin_post_system_entry, 0147) checks only that the PERIOD ID passed is open. Nothing ties an
--      entry's entry_date to that period, or the period to the entry's company. Payroll (pay_date), opening balances
--      (as_of), inventory (current_date) and asset disposal date the entry one way and take the period from the client,
--      so an entry dated 28 Nov posted with December's id changed November's closed statements (they filter by
--      entry_date, 0144) while the integrity check (joined by period_id, 0178) still said "no new activity".
--      src/app/api/finance/inventory/route.ts cited a "0196 containment trigger" for this; no such migration exists.
--   2. "fin_periods - write" (0117) is FOR ALL for controller/CFO, so a controller could PATCH a locked period back to
--      open (or move a closed period's dates) directly, skipping the transition RPCs and the CFO-only lock.
--      fin_reopen_year (0151) unlocked a year's locked periods with only controller authority.
--   3. fin_close_year locks periods without stamping closed_at, so the integrity check (created_at > closed_at) never
--      saw activity in a year-end-locked period.
--   4. A journal or bill line could name another company's account (only a foreign key).
--
-- Production at the time [OBSERVED, read-only probe 2026-12-14]: 1 company with finance, 1 period (open), 0 journal
-- entries, 0 bills, 0 invoices — nothing existing can violate the new checks.

-- ── 1. An entry sits inside its period, and the period is its company's ─────────────────────────────────────────────
create or replace function public.fin_entry_in_its_period()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_start date; v_end date;
begin
  select company_id, start_date, end_date into v_company, v_start, v_end from fin_periods where id = new.period_id;
  if v_company is null or v_company <> new.company_id then
    raise exception 'fin_journal_entries: period % is not one of this company''s periods', new.period_id using errcode = 'P0001';
  end if;
  if new.entry_date < v_start or new.entry_date > v_end then
    raise exception 'fin_journal_entries: entry date % is outside its period (% to %) — post it in the period that contains its date',
      new.entry_date, v_start, v_end using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.fin_entry_in_its_period() from public, anon, authenticated;

drop trigger if exists fin_entry_in_its_period_trg on fin_journal_entries;
create trigger fin_entry_in_its_period_trg
  before insert or update of entry_date, period_id, company_id on fin_journal_entries
  for each row execute function public.fin_entry_in_its_period();

-- ── 2. Period status and a non-open period's dates change only through the RPCs ──────────────────────────────────────
-- The RPCs are SECURITY DEFINER (current_user is their owner); a member's direct write runs as authenticated.
-- 3. A period moving to locked keeps when (and by whom) it was closed, so the integrity check can see later activity.
-- SECURITY INVOKER on purpose: current_user must be the WRITER (authenticated for a member's direct write, the RPC's
-- owner inside a SECURITY DEFINER RPC). A definer trigger would always see its own owner and let everything through.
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
  if new.status = 'locked' and old.status is distinct from 'locked' and new.closed_at is null then
    new.closed_at := now();
    new.closed_by := coalesce(new.closed_by, auth.uid());
  end if;
  return new;
end $$;
revoke all on function public.fin_periods_guard() from public, anon, authenticated;

drop trigger if exists fin_periods_guard_trg on fin_periods;
create trigger fin_periods_guard_trg
  before insert or update on fin_periods
  for each row execute function public.fin_periods_guard();

-- Reopening a closed year unlocks its locked periods: a lock is CFO-only (fin_lock_period), so its undo is too.
-- Body as 0151, with the gate raised from fin_can_configure() to the CFO role.
create or replace function fin_reopen_year(p_fiscal_year int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_entry uuid; v_period uuid; v_date date; v_lines jsonb; v_rev uuid;
begin
  v_company := auth_company_id();
  if not fin_can_configure() then raise exception 'Not authorized to reopen the year'; end if;
  if fin_effective_role() <> 'cfo' then raise exception 'Only a CFO-level role can reopen a closed year (it unlocks locked periods)'; end if;
  select entry_id into v_entry from fin_year_closes where company_id = v_company and fiscal_year = p_fiscal_year;
  if v_entry is null then raise exception 'Fiscal year % is not closed', p_fiscal_year; end if;

  -- Unlock the year's periods so the reversal can post.
  update fin_periods set status = 'open'
    where company_id = v_company and status = 'locked'
      and start_date >= make_date(p_fiscal_year, 1, 1) and end_date <= make_date(p_fiscal_year, 12, 31);

  -- Reversal lines = the closing entry's lines with debit/credit flipped.
  select coalesce(jsonb_agg(jsonb_build_object(
           'account_id', l.account_id, 'debit', l.base_credit, 'credit', l.base_debit,
           'currency', l.currency, 'memo', 'Reopen ' || p_fiscal_year) order by l.line_no), '[]'::jsonb)
    into v_lines from fin_journal_lines l where l.entry_id = v_entry;

  v_date := make_date(p_fiscal_year, 12, 31);
  select id into v_period from fin_periods
    where company_id = v_company and status = 'open' and v_date between start_date and end_date
    order by start_date desc limit 1;
  if v_period is null then raise exception 'The period covering % must be open to post the reversal', v_date; end if;

  v_rev := fin_post_system_entry(v_company, v_date, v_period, 'Reopen year ' || p_fiscal_year, 'close', v_lines);
  delete from fin_year_closes where company_id = v_company and fiscal_year = p_fiscal_year;
  return v_rev;
end $$;

-- ── 4. A line's account is its own company's ──────────────────────────────────────────────────────────────────────────
create or replace function public.fin_line_account_same_company()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  select company_id into v_company from fin_accounts where id = new.account_id;
  if v_company is null or v_company <> new.company_id then
    raise exception '%: account % is not one of this company''s accounts', tg_table_name, new.account_id using errcode = 'P0001';
  end if;
  if tg_table_name = 'fin_journal_lines' then
    select company_id into v_company from fin_journal_entries where id = new.entry_id;
    if v_company is null or v_company <> new.company_id then
      raise exception 'fin_journal_lines: the line and its entry belong to different companies' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fin_line_account_same_company() from public, anon, authenticated;

drop trigger if exists fin_journal_lines_account_company_trg on fin_journal_lines;
create trigger fin_journal_lines_account_company_trg
  before insert or update of account_id, company_id, entry_id on fin_journal_lines
  for each row execute function public.fin_line_account_same_company();

drop trigger if exists fin_bill_lines_account_company_trg on fin_bill_lines;
create trigger fin_bill_lines_account_company_trg
  before insert or update of account_id, company_id on fin_bill_lines
  for each row execute function public.fin_line_account_same_company();
