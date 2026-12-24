-- 0589 — A company that sets up finance today can post payroll, depreciation and disposals.
--
-- Why
-- ───
-- fin_post_payroll_run needs 6000, 2300 and 2400 (and 6100 and 2500 for employer tax); fin_run_depreciation needs
-- 6500 and 1900; fin_dispose_asset needs 1900 and 7100. 0166 and 0167 inserted those accounts once, for companies that
-- already had a chart on the day they ran. fin_init_company never seeded them (it seeds 6000 only), and no screen can
-- add an account, so on any company set up since, a CFO posting payroll was refused with "Payroll accounts missing"
-- and depreciation with "account missing", with no way to fix it (supervisor 2026-12-24, run as a CFO on a company
-- set up with fin_init_company). Production's one finance company predates them and has them all (read-only probe
-- 2026-12-24), so this protects the companies that set up finance from now on.
--
-- Fix
-- ───
-- fin_init_company (as 0583 left it, unchanged otherwise) also inserts those seven accounts, skipping codes the chart
-- already has. A backfill gives them to every company that has a chart. 6000 is already seeded as Operating
-- Expenses, which payroll posts salary to, and is not renamed. The inventory accounts stay with the first item (0588).
--
-- Safe to re-run: create or replace, and on conflict do nothing.

CREATE OR REPLACE FUNCTION public.fin_init_company(p_base_currency character DEFAULT 'USD'::bpchar)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v_year text; v_start date; v_end date;
begin
  v_company := auth_company_id();
  if v_company is null then raise exception 'No company in context'; end if;
  if not fin_can_configure() then raise exception 'Not authorized to initialize finance'; end if;

  insert into fin_settings (company_id, base_currency, created_by)
    values (v_company, upper(p_base_currency), auth.uid()) on conflict (company_id) do nothing;

  insert into fin_accounts (company_id, code, name, type, normal_balance, is_system) values
    (v_company, '1000', 'Cash',                'asset',     'debit',  false),
    (v_company, '1100', 'Accounts Receivable', 'asset',     'debit',  false),
    (v_company, '1200', 'Tax Receivable',      'asset',     'debit',  false),
    (v_company, '1500', 'Fixed Assets',        'asset',     'debit',  false),
    (v_company, '2000', 'Accounts Payable',    'liability', 'credit', false),
    (v_company, '2100', 'Taxes Payable',       'liability', 'credit', false),
    (v_company, '2200', 'Employee Reimbursements Payable', 'liability', 'credit', false),
    (v_company, '3000', 'Retained Earnings',   'equity',    'credit', true),
    (v_company, '3100', 'Owner Equity',        'equity',    'credit', false),
    (v_company, '4000', 'Revenue',             'revenue',   'credit', false),
    (v_company, '5000', 'Cost of Goods Sold',  'expense',   'debit',  false),
    (v_company, '6000', 'Operating Expenses',  'expense',   'debit',  false),
    (v_company, '7900', 'FX Gain/Loss',        'expense',   'debit',  true)
    on conflict (company_id, code) do nothing;

  -- The accounts payroll and fixed assets post to (0589). 0166 and 0167 gave them only to companies that already had
  -- a chart that day, and nothing added them later, so payroll, depreciation and disposal were refused on every company
  -- set up since. Inventory accounts are left to the first item (0588), which also settles the cost of goods class.
  insert into fin_accounts (company_id, code, name, type, subtype, normal_balance, is_system) values
    (v_company, '1900', 'Accumulated Depreciation', 'liability', 'contra_asset', 'credit', true),
    (v_company, '6500', 'Depreciation Expense',     'expense',   'operating',    'debit',  true),
    (v_company, '7100', 'Gain/Loss on Disposal',    'revenue',   'other',        'credit', true),
    (v_company, '6100', 'Employer Tax Expense',     'expense',   'payroll',      'debit',  true),
    (v_company, '2300', 'Net Pay Payable',          'liability', 'payroll',      'credit', true),
    (v_company, '2400', 'Withholdings Payable',     'liability', 'payroll',      'credit', true),
    (v_company, '2500', 'Employer Tax Payable',     'liability', 'payroll',      'credit', true)
    on conflict (company_id, code) do nothing;

  -- Seed a current-year OPEN period so the company can post immediately. Only if it has none
  -- (avoids the non-overlap trigger tripping on an existing period).
  v_year  := to_char(fin_company_today(v_company), 'YYYY');
  v_start := date_trunc('year', fin_company_today(v_company))::date;
  v_end   := (date_trunc('year', fin_company_today(v_company)) + interval '1 year' - interval '1 day')::date;
  if not exists (select 1 from fin_periods where company_id = v_company) then
    insert into fin_periods (company_id, name, start_date, end_date, status, created_by)
      values (v_company, v_year, v_start, v_end, 'open', auth.uid());
  end if;
end $function$;

-- Backfill: every company with a chart gets the same accounts, skipping codes it already has.
insert into fin_accounts (company_id, code, name, type, subtype, normal_balance, is_system)
select co.company_id, v.code, v.name, v.type, v.subtype, v.nb, true
from (select distinct company_id from fin_accounts) co
cross join (values
  ('1900', 'Accumulated Depreciation', 'liability', 'contra_asset', 'credit'),
  ('6500', 'Depreciation Expense',     'expense',   'operating',    'debit'),
  ('7100', 'Gain/Loss on Disposal',    'revenue',   'other',        'credit'),
  ('6100', 'Employer Tax Expense',     'expense',   'payroll',      'debit'),
  ('2300', 'Net Pay Payable',          'liability', 'payroll',      'credit'),
  ('2400', 'Withholdings Payable',     'liability', 'payroll',      'credit'),
  ('2500', 'Employer Tax Payable',     'liability', 'payroll',      'credit')
) as v(code, name, type, subtype, nb)
on conflict (company_id, code) do nothing;
