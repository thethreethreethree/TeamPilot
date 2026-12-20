-- 0571 — Profit-and-loss figures leave out the year-end closing entry.
--
-- Review 2026-12-21: fin_close_year (0151) posts a closing entry dated Dec 31, source 'close', that moves every
-- revenue and expense balance into Retained Earnings; fin_reopen_year posts its reversal with the same source.
-- No P&L aggregate excluded it, so once a year was closed its income statement showed revenue 0, expenses 0,
-- net income 0; the trailing-3-month runway burn jumped by the whole year's profit; trailing-12-month KPIs went
-- wrong until the next December; budget-vs-actual for company-level lines zeroed; and the Dec overhead pool
-- (and so every cost centre's allocated overhead) dropped by the year's indirect spend.
--
-- Each object below is its latest definition (file named per object) with ONE added condition:
-- e.source is distinct from 'close'. Balance figures keep the entry on purpose: the trial balance, the balance
-- sheet (fin_statements 'asof'), fin_account_balances and fin_dashboard_summary must show revenue and expense
-- reset into Retained Earnings, or the sheet would not tie. Not touched because a closing line carries no
-- project, cost centre or problem and never touches cash: fin_project_profitability, fin_cost_center_profitability,
-- fin_direct_cost_by_project, fin_cost_by_problem, fin_project_profit_loaded, fin_unit_economics, fin_cash_flow.
-- fin_overhead_by_cost_center and break-even read fin_overhead_pool / fin_cost_behaviour and inherit the fix.
-- Columns are unchanged, so create or replace keeps every dependent view. Safe to re-run.

-- fin_cost_attribution_coverage: from 0179
create or replace view fin_cost_attribution_coverage with (security_invoker = true) as
  select l.company_id,
         sum(l.base_debit - l.base_credit) filter (where l.problem_id is not null)::numeric(19,4) as tagged_cost,
         sum(l.base_debit - l.base_credit) filter (where l.problem_id is null)::numeric(19,4)     as untagged_cost,
         case when sum(l.base_debit - l.base_credit) > 0
              then round(
                     coalesce(sum(l.base_debit - l.base_credit) filter (where l.problem_id is not null), 0)
                     / sum(l.base_debit - l.base_credit), 4)
         end as tagged_share
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted' and e.source is distinct from 'close'
    join fin_accounts a        on a.id = l.account_id
   where a.type = 'expense'
   group by l.company_id;

-- fin_cost_behaviour: from 0176
create or replace view fin_cost_behaviour with (security_invoker = true) as
  select l.company_id,
         date_trunc('month', e.entry_date)::date as month,
         sum(case when a.type = 'revenue'
                  then l.base_credit - l.base_debit else 0 end)::numeric(19,4) as revenue,
         sum(case when a.type = 'expense' and a.cost_type = 'direct'
                  then l.base_debit - l.base_credit else 0 end)::numeric(19,4) as variable_cost,
         sum(case when a.type = 'expense' and a.cost_type <> 'direct'
                  then l.base_debit - l.base_credit else 0 end)::numeric(19,4) as fixed_cost
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted' and e.source is distinct from 'close'
    join fin_accounts a        on a.id = l.account_id
   where a.type in ('revenue','expense')
   group by l.company_id, date_trunc('month', e.entry_date);

-- fin_overhead_pool: from 0173
create or replace view fin_overhead_pool with (security_invoker = true) as
  select l.company_id,
         date_trunc('month', e.entry_date)::date as month,
         sum(l.base_debit - l.base_credit)       as overhead
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted' and e.source is distinct from 'close'
    join fin_accounts a        on a.id = l.account_id
   where a.type = 'expense'
     and a.cost_type = 'indirect'
     and l.project_id is null
   group by l.company_id, date_trunc('month', e.entry_date);

-- fin_budget_variance: from 0191
create or replace view fin_budget_variance with (security_invoker = true) as
select
  bl.id as budget_line_id, bl.company_id, bl.budget_id, b.fiscal_year, b.name as budget_name,
  bl.account_id, a.code, a.name as account_name, a.type,
  bl.cost_center_id, bl.period_index, bl.amount as budget,
  coalesce((
    select sum(case when a.type in ('revenue','liability','equity')
                    then l.base_credit - l.base_debit
                    else l.base_debit - l.base_credit end)
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id
    where l.account_id = bl.account_id and e.status = 'posted' and e.source is distinct from 'close'
      and l.cost_center_id is not distinct from bl.cost_center_id
      and extract(year from e.entry_date) = b.fiscal_year
      and (bl.period_index = 0
         or (b.granularity = 'quarterly' and extract(quarter from e.entry_date) = bl.period_index)
         or (b.granularity = 'monthly'   and extract(month   from e.entry_date) = bl.period_index))
  ), 0) as actual,

  -- ── NEW: the threshold, and whether this line has breached it ──
  s.variance_alert_pct as alert_threshold_pct,

  -- How far off, as a percentage of budget. NULL when the budget is zero — a percentage of nothing is
  -- undefined, not infinite, and certainly not 0. A 0 here would silently classify a line that spent
  -- £40,000 against a £0 budget as perfectly on-plan.
  case when bl.amount <> 0 then
    round(((coalesce((
      select sum(case when a.type in ('revenue','liability','equity')
                      then l.base_credit - l.base_debit
                      else l.base_debit - l.base_credit end)
      from fin_journal_lines l
      join fin_journal_entries e on e.id = l.entry_id
      where l.account_id = bl.account_id and e.status = 'posted' and e.source is distinct from 'close'
        and l.cost_center_id is not distinct from bl.cost_center_id
        and extract(year from e.entry_date) = b.fiscal_year
        and (bl.period_index = 0
         or (b.granularity = 'quarterly' and extract(quarter from e.entry_date) = bl.period_index)
         or (b.granularity = 'monthly'   and extract(month   from e.entry_date) = bl.period_index))
    ), 0) - bl.amount) / abs(bl.amount)) * 100, 2)
  end as variance_pct,

  -- THE ALERT. Direction-aware, deliberately:
  --   expense → alert when actual is ABOVE budget by more than the threshold (overspend)
  --   revenue → alert when actual is BELOW budget by more than the threshold (undershoot)
  -- A naive abs(variance) > threshold would fire happily on a month the company BEAT its sales target,
  -- and an alert that celebrates good news is an alert people stop reading.
  case when bl.amount <> 0 then
    case when a.type = 'revenue'
      then ((bl.amount - coalesce((
             select sum(l.base_credit - l.base_debit)
               from fin_journal_lines l
               join fin_journal_entries e on e.id = l.entry_id
              where l.account_id = bl.account_id and e.status = 'posted' and e.source is distinct from 'close'
                and l.cost_center_id is not distinct from bl.cost_center_id
                and extract(year from e.entry_date) = b.fiscal_year
                and (bl.period_index = 0
         or (b.granularity = 'quarterly' and extract(quarter from e.entry_date) = bl.period_index)
         or (b.granularity = 'monthly'   and extract(month   from e.entry_date) = bl.period_index))
           ), 0)) / abs(bl.amount)) * 100 > s.variance_alert_pct
      else ((coalesce((
             select sum(l.base_debit - l.base_credit)
               from fin_journal_lines l
               join fin_journal_entries e on e.id = l.entry_id
              where l.account_id = bl.account_id and e.status = 'posted' and e.source is distinct from 'close'
                and l.cost_center_id is not distinct from bl.cost_center_id
                and extract(year from e.entry_date) = b.fiscal_year
                and (bl.period_index = 0
         or (b.granularity = 'quarterly' and extract(quarter from e.entry_date) = bl.period_index)
         or (b.granularity = 'monthly'   and extract(month   from e.entry_date) = bl.period_index))
           ), 0) - bl.amount) / abs(bl.amount)) * 100 > s.variance_alert_pct
    end
  end as is_alert

from fin_budget_lines bl
join fin_budgets  b on b.id = bl.budget_id
join fin_accounts a on a.id = bl.account_id
join fin_settings s on s.company_id = bl.company_id;

-- fin_kpis: from 0165
create or replace view fin_kpis with (security_invoker = true) as
with base as (
  select
    c.id as company_id,
    -- Trailing 12 months of posted activity. A shorter window makes every ratio hostage to one big invoice.
    (current_date - interval '12 months')::date as win_from,
    current_date as win_to
  from companies c
),
amounts as (
  select
    b.company_id,
    b.win_from,
    b.win_to,
    -- Revenue is credit-normal: credits increase it.
    coalesce(sum(case when a.type = 'revenue' then l.base_credit - l.base_debit else 0 end), 0) as revenue,
    -- Expenses are debit-normal.
    coalesce(sum(case when a.type = 'expense' then l.base_debit - l.base_credit else 0 end), 0) as expenses,
    -- COGS only if a Cost of Goods Sold account actually exists (subtype or the conventional 5xxx code).
    -- If none exists we must NOT silently treat all expense as COGS — see the header.
    coalesce(sum(case
        when a.type = 'expense'
         and (coalesce(a.subtype,'') = 'cogs' or a.code like '5%')
        then l.base_debit - l.base_credit else 0 end), 0) as cogs,
    -- Does a COGS account exist at all? This is the flag that decides whether gross margin is honest.
    bool_or(a.type = 'expense' and (coalesce(a.subtype,'') = 'cogs' or a.code like '5%')) as has_cogs
  from base b
  join fin_journal_entries e
    on e.company_id = b.company_id
   and e.status = 'posted'
   and e.source is distinct from 'close'
   and e.entry_date between b.win_from and b.win_to
  join fin_journal_lines l on l.entry_id = e.id
  join fin_accounts a on a.id = l.account_id
  group by b.company_id, b.win_from, b.win_to
),
cash_now as (
  select cf.company_id, coalesce(sum(l.base_debit - l.base_credit), 0) as cash_balance
  from fin_cash_accounts cf
  join fin_journal_lines l on l.account_id = cf.id
  join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
  group by cf.company_id
),
receivables as (
  -- What customers still owe: issued invoices, net of receipts and issued credit notes.
  select
    i.company_id,
    coalesce(sum(
      (select coalesce(sum(il.amount + il.tax_amount),0) from fin_invoice_lines il where il.invoice_id = i.id)
      - (select coalesce(sum(r.amount),0) from fin_receipts r where r.invoice_id = i.id)
      - (select coalesce(sum(cl.amount + cl.tax_amount),0)
           from fin_credit_note_lines cl
           join fin_credit_notes cn on cn.id = cl.credit_note_id
          where cn.invoice_id = i.id and cn.status = 'issued')
    ), 0) as ar_outstanding
  from fin_invoices i
  where i.status = 'sent'
  group by i.company_id
)
select
  am.company_id,
  am.win_from,
  am.win_to,
  am.revenue,
  am.expenses,
  (am.revenue - am.expenses)                as net_profit,
  coalesce(cn.cash_balance, 0)              as cash_balance,
  coalesce(rc.ar_outstanding, 0)            as ar_outstanding,

  -- ── Burn: average monthly NET cash consumption over the window. NULL if the company is profitable
  --    (a "burn rate" for a profitable company is not a small number, it is a meaningless one).
  case
    when (am.expenses - am.revenue) > 0
      then round((am.expenses - am.revenue) / 12.0, 4)
    else null
  end                                        as monthly_burn,

  -- ── Runway: months of cash left at that burn. NULL when not burning (infinite runway is not "0").
  case
    when (am.expenses - am.revenue) > 0 and coalesce(cn.cash_balance,0) > 0
      then round(coalesce(cn.cash_balance,0) / nullif((am.expenses - am.revenue) / 12.0, 0), 1)
    else null
  end                                        as runway_months,

  -- ── DSO: how many days of sales are sitting unpaid. NULL when there is no revenue to divide by —
  --    a DSO of 0 on zero revenue would read as "customers pay instantly", the opposite of the truth.
  case
    when am.revenue > 0
      then round(coalesce(rc.ar_outstanding,0) / nullif(am.revenue / 365.0, 0), 1)
    else null
  end                                        as dso_days,

  -- ── Gross margin: HONESTLY NULL until COGS is tracked. See the header — reporting
  --    (revenue − all expenses)/revenue here would silently redefine gross margin as NET margin and
  --    invite a false comparison against industry gross-margin benchmarks.
  case
    when am.has_cogs and am.revenue > 0
      then round(((am.revenue - am.cogs) / nullif(am.revenue, 0)) * 100, 1)
    else null
  end                                        as gross_margin_pct,

  -- ── Net margin: this one we CAN compute honestly today, so it is exposed and clearly named.
  case
    when am.revenue > 0
      then round(((am.revenue - am.expenses) / nullif(am.revenue, 0)) * 100, 1)
    else null
  end                                        as net_margin_pct,

  am.has_cogs                                as cogs_tracked
from amounts am
left join cash_now    cn on cn.company_id = am.company_id
left join receivables rc on rc.company_id = am.company_id;

-- fin_runway: from 0149
create or replace function fin_runway()
returns jsonb language sql stable security invoker set search_path = public as $$
  with co as (select auth_company_id() as cid),
  cash as (
    select coalesce(sum(balance),0) as v from fin_account_balances
    where company_id = (select cid from co) and type = 'asset' and (name ilike '%cash%' or name ilike '%bank%')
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

-- fin_statements: from 0144
create or replace function fin_statements(p_from date default null, p_to date default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with lines as (
    select a.id as account_id, a.code, a.name, a.type,
           coalesce(l.base_debit, 0)  as base_debit,
           coalesce(l.base_credit, 0) as base_credit,
           e.entry_date,
           e.source
    from fin_accounts a
    left join fin_journal_lines   l on l.account_id = a.id
    left join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
    where a.company_id = auth_company_id()
  ),
  -- as-of p_to (Trial Balance + Balance Sheet): posted entries dated on/before p_to.
  asof as (
    select account_id, code, name, type,
           sum(base_debit)  filter (where entry_date is not null and (p_to is null or entry_date <= p_to)) as debit_total,
           sum(base_credit) filter (where entry_date is not null and (p_to is null or entry_date <= p_to)) as credit_total
    from lines group by account_id, code, name, type
  ),
  -- over [p_from, p_to] (Income Statement): posted entries dated within the range.
  period as (
    select account_id, code, name, type,
           sum(base_debit)  filter (where entry_date is not null and source is distinct from 'close' and (p_from is null or entry_date >= p_from) and (p_to is null or entry_date <= p_to)) as debit_total,
           sum(base_credit) filter (where entry_date is not null and source is distinct from 'close' and (p_from is null or entry_date >= p_from) and (p_to is null or entry_date <= p_to)) as credit_total
    from lines group by account_id, code, name, type
  ),
  a as (select account_id, code, name, type,
               coalesce(debit_total,0) as debit_total, coalesce(credit_total,0) as credit_total,
               (coalesce(debit_total,0) - coalesce(credit_total,0)) as net
        from asof),
  p as (select account_id, code, name, type,
               coalesce(debit_total,0) as debit_total, coalesce(credit_total,0) as credit_total
        from period)
  select jsonb_build_object(
    'trial_balance', jsonb_build_object(
      'rows', (select coalesce(jsonb_agg(jsonb_build_object(
                 'account_id', account_id, 'code', code, 'name', name, 'type', type,
                 'debit', greatest(net, 0), 'credit', greatest(-net, 0)) order by code), '[]'::jsonb)
               from a where net <> 0),
      'total_debit',  (select coalesce(sum(greatest(net, 0)), 0)  from a),
      'total_credit', (select coalesce(sum(greatest(-net, 0)), 0) from a)
    ),
    'income_statement', jsonb_build_object(
      'revenue',  (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',credit_total-debit_total) order by code),'[]'::jsonb) from p where type='revenue' and (credit_total-debit_total) <> 0),
      'expenses', (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',debit_total-credit_total) order by code),'[]'::jsonb) from p where type='expense' and (debit_total-credit_total) <> 0),
      'total_revenue',  (select coalesce(sum(credit_total-debit_total),0) from p where type='revenue'),
      'total_expenses', (select coalesce(sum(debit_total-credit_total),0) from p where type='expense'),
      'net_income',     (select coalesce(sum(credit_total-debit_total),0) from p where type='revenue')
                      - (select coalesce(sum(debit_total-credit_total),0) from p where type='expense')
    ),
    'balance_sheet', jsonb_build_object(
      'assets',      (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',debit_total-credit_total) order by code),'[]'::jsonb) from a where type='asset' and (debit_total-credit_total) <> 0),
      'liabilities', (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',credit_total-debit_total) order by code),'[]'::jsonb) from a where type='liability' and (credit_total-debit_total) <> 0),
      'equity',      (select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'amount',credit_total-debit_total) order by code),'[]'::jsonb) from a where type='equity' and (credit_total-debit_total) <> 0),
      'total_assets',      (select coalesce(sum(debit_total-credit_total),0) from a where type='asset'),
      'total_liabilities', (select coalesce(sum(credit_total-debit_total),0) from a where type='liability'),
      'total_equity',      (select coalesce(sum(credit_total-debit_total),0) from a where type='equity'),
      -- cumulative net income as-of p_to (keeps the sheet tying out)
      'net_income',        (select coalesce(sum(credit_total-debit_total),0) from a where type='revenue')
                         - (select coalesce(sum(debit_total-credit_total),0) from a where type='expense')
    )
  );
$$;
