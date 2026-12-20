-- 0575 — The finance dashboard and the runway read cash the same way as the KPIs, cash flow and forecast.
--
-- Review 2026-12-21: "cash" had two definitions on one dashboard. fin_dashboard_summary (0185) and fin_runway
-- (0149, last redefined in 0571) summed asset accounts whose NAME contains "cash" or "bank"; fin_kpis,
-- fin_cash_flow and fin_cash_today use fin_cash_accounts (bank-linked accounts or 1000 Cash, 0164). An account
-- named "Petty Cash" or "Cash Clearing" landed in one figure and not the other, so the strip and the cards
-- disagreed. Both now read fin_cash_today (posted lines only since 0573). Columns unchanged. Safe to re-run.

-- fin_dashboard_summary: from 0185
create or replace function fin_dashboard_summary()
returns jsonb language sql stable security invoker set search_path = public as $$
  with co as (select auth_company_id() as cid)
  select jsonb_build_object(
    'base_currency',     (select base_currency from fin_settings where company_id = (select cid from co)),
    'has_data',          exists(select 1 from fin_journal_entries where company_id = (select cid from co) and status = 'posted'),
    -- One definition of cash (fin_cash_accounts via fin_cash_today), shared with the KPIs, cash flow and forecast.
    'cash_on_hand',      (select coalesce(sum(cash_now),0) from fin_cash_today where company_id = (select cid from co)),
    'total_assets',      (select coalesce(sum(balance),0) from fin_account_balances where company_id = (select cid from co) and type = 'asset'),
    'total_liabilities', (select coalesce(sum(balance),0) from fin_account_balances where company_id = (select cid from co) and type = 'liability'),
    'total_equity',      (select coalesce(sum(balance),0) from fin_account_balances where company_id = (select cid from co) and type = 'equity'),
    'total_revenue',     (select coalesce(sum(balance),0) from fin_account_balances where company_id = (select cid from co) and type = 'revenue'),
    'total_expenses',    (select coalesce(sum(balance),0) from fin_account_balances where company_id = (select cid from co) and type = 'expense'),
    'net_income',        (select coalesce(sum(case when type = 'revenue' then balance else -balance end),0) from fin_account_balances where company_id = (select cid from co) and type in ('revenue','expense')),
    -- FIX: net issued credit notes (the `credited` column 0143 added) so this ties to GL AR.
    'ar_outstanding',    (select coalesce(sum(total - received - credited),0) from fin_invoice_summary where company_id = (select cid from co) and status = 'sent'),
    'ap_outstanding',    (select coalesce(sum(total - paid),0) from fin_bill_summary where company_id = (select cid from co) and status = 'approved'),
    'expense_breakdown', (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',balance) order by balance desc) filter (where balance <> 0),'[]'::jsonb) from fin_account_balances where company_id = (select cid from co) and type = 'expense'),
    'trial_balance',     (select jsonb_build_object('debits',total_debits,'credits',total_credits,'difference',difference) from fin_trial_balance where company_id = (select cid from co))
  );
$$;

-- fin_runway: from 0571
create or replace function fin_runway()
returns jsonb language sql stable security invoker set search_path = public as $$
  with co as (select auth_company_id() as cid),
  cash as (
    select coalesce(sum(cash_now),0) as v from fin_cash_today where company_id = (select cid from co)
  ),
  burn as (
    select coalesce(sum(case when a.type='expense' then l.base_debit - l.base_credit
                             when a.type='revenue' then -(l.base_credit - l.base_debit) else 0 end), 0) / 3.0 as monthly
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id
    join fin_accounts a on a.id = l.account_id
    where l.company_id = (select cid from co) and e.status = 'posted' and e.source is distinct from 'close'
      and a.type in ('expense','revenue')
      and e.entry_date >= (current_date - interval '3 months')
  )
  select jsonb_build_object(
    'cash_on_hand', (select v from cash),
    'monthly_burn', (select monthly from burn),
    'runway_months', case when (select monthly from burn) > 0
                          then round((select v from cash) / (select monthly from burn), 1)
                          else null end
  );
$$;
