-- 0583 — Finance dates follow the company's own day, not the database's UTC day.
--
-- Every finance function and view that asked "what is today?" used current_date, which is the database's
-- day in UTC. The one company running finance in production is on Asia/Hong_Kong (UTC+8), so for the first
-- eight hours of every local day the ledger thought it was still yesterday: bills and invoices aged a day
-- late, dunning stages and due payments fired a day late, recurring entries and report schedules ran a day
-- late, approval delegations ran past their last day, system postings were dated yesterday, and "this
-- month" reports started on the previous month on the 1st. The rest of the product already counts the
-- company day (companies.timezone, validated IANA, default UTC, not null).
--
-- fin_company_today(company) is that day. It is a plain SQL function so views can inline it per row, and it
-- falls back to the database day when the company row cannot be read. Each object below is its live
-- definition (from the database at 0582) with current_date replaced by fin_company_today(<its company>);
-- nothing else in them changed. Comments in the bodies are kept; formatting is Postgres's canonical form.

create or replace function fin_company_today(p_company uuid)
returns date language sql stable set search_path = public as $$
  select coalesce(
    (select (now() at time zone c.timezone)::date from companies c where c.id = p_company),
    current_date);
$$;
grant execute on function fin_company_today(uuid) to authenticated, service_role;

-- fin_adjust_inventory: 1 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_adjust_inventory(p_item uuid, p_qty_delta numeric, p_period uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_co uuid; v_qty numeric(19,4); v_avg numeric(19,4);
  v_asset uuid; v_wo uuid; v_entry uuid; v_value numeric(19,4);
begin
  if p_qty_delta = 0 then raise exception 'An adjustment must change the quantity'; end if;
  if p_reason is null or btrim(p_reason) = '' then
    -- A write-off with no reason is the shape every inventory fraud takes. The reason is not paperwork; it
    -- is the only thing standing between "damaged in transit" and "walked out of the door".
    raise exception 'An inventory adjustment must state a reason';
  end if;
  -- Adjustments are configure-level, NOT entry-level. Anyone who can enter a sale must not be able to make
  -- the shortfall disappear afterwards — that combination is the whole fraud, executed by one person.
  if not fin_can_configure() then
    raise exception 'Only a controller or CFO may adjust inventory';
  end if;

  select company_id, qty_on_hand, avg_cost, asset_account_id
    into v_co, v_qty, v_avg, v_asset
    from fin_inventory_items where id = p_item for update;

  if v_co is null or v_co <> auth_company_id() then
    raise exception 'Inventory item not found in your company';
  end if;
  if v_qty + p_qty_delta < 0 then
    raise exception 'That adjustment would take stock below zero (% on hand)', v_qty;
  end if;

  v_value := round(abs(p_qty_delta) * v_avg, 4);
  v_asset := coalesce(v_asset, fin_account_by_code(v_co, '1300'));
  v_wo    := fin_account_by_code(v_co, '5900');

  v_entry := fin_post_system_entry(
    v_co, fin_company_today(v_co), p_period,
    'Inventory adjustment: ' || p_reason,
    'inventory_adjustment:' || p_item::text,
    case when p_qty_delta < 0 then
      -- Stock lost: Dr Write-offs / Cr Inventory.
      jsonb_build_array(
        jsonb_build_object('account_id', v_wo,    'debit', v_value, 'credit', 0, 'memo', p_reason),
        jsonb_build_object('account_id', v_asset, 'debit', 0, 'credit', v_value, 'memo', 'Stock written off')
      )
    else
      -- Stock found: Dr Inventory / Cr Write-offs (a credit BACK to the expense — we do not book found
      -- stock as revenue; it was never sold, it was merely miscounted).
      jsonb_build_array(
        jsonb_build_object('account_id', v_asset, 'debit', v_value, 'credit', 0, 'memo', p_reason),
        jsonb_build_object('account_id', v_wo,    'debit', 0, 'credit', v_value, 'memo', 'Stock found')
      )
    end
  );

  update fin_inventory_items set qty_on_hand = v_qty + p_qty_delta where id = p_item;

  insert into fin_inventory_movements (company_id, item_id, kind, qty, unit_cost, avg_after, entry_id, reason)
       values (v_co, p_item,
               case when p_qty_delta < 0 then 'write_off' else 'adjustment' end,
               p_qty_delta, v_avg, v_avg, v_entry, p_reason);

  return v_entry;
end $function$;

-- fin_approve_expense_report: 2 use(s) of the database date now read the company day (v_company).
CREATE OR REPLACE FUNCTION public.fin_approve_expense_report(p_report_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company uuid; v_status text; v_emp uuid; v_base char(3); v_period uuid;
  v_pay uuid; v_taxrec uuid; v_lines jsonb; v_tax numeric(19,4); v_entry uuid;
begin
  if not fin_can_approve() then raise exception 'Not authorized to approve expense reports'; end if;
  select company_id, status, employee_user_id into v_company, v_status, v_emp
    from fin_expense_reports where id = p_report_id for update;   -- lock: serialize concurrent approvals (no double-post)
  if v_company is null or v_company <> auth_company_id() then raise exception 'Report not found in your company'; end if;
  if v_status <> 'submitted' then raise exception 'Only a submitted report can be approved (current: %)', v_status; end if;
  if v_emp = auth.uid() then raise exception 'Segregation of duties: you cannot approve your own expense report'; end if;

  select base_currency into v_base from fin_settings where company_id = v_company;
  select id into v_period from fin_periods
    where company_id = v_company and status = 'open' and fin_company_today(v_company) between start_date and end_date
    order by start_date desc limit 1;
  if v_period is null then raise exception 'No OPEN period covers today (for the reimbursement liability)'; end if;

  v_pay    := fin_account_by_code(v_company, '2200');
  v_taxrec := fin_account_by_code(v_company, '1200');
  if v_pay is null then raise exception 'Employee Reimbursements Payable (2200) missing — initialize finance'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'account_id', account_id, 'debit', amount, 'credit', 0, 'currency', v_base,
           'memo', coalesce(description,''),
           'cost_center_id', cost_center_id, 'project_id', project_id) order by line_no), '[]'::jsonb),
         coalesce(sum(tax_amount),0)
    into v_lines, v_tax from fin_expense_items where report_id = p_report_id;
  if jsonb_array_length(v_lines) = 0 then raise exception 'Report has no items'; end if;

  if v_tax > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', v_taxrec, 'debit', v_tax, 'credit', 0, 'currency', v_base, 'memo', 'Input tax'));
  end if;
  v_lines := v_lines || jsonb_build_array(jsonb_build_object(
    'account_id', v_pay, 'debit', 0,
    'credit', (select coalesce(sum(amount + tax_amount),0) from fin_expense_items where report_id = p_report_id),
    'currency', v_base, 'memo', 'Owed to employee'));

  v_entry := fin_post_system_entry(v_company, fin_company_today(v_company), v_period,
    'Expense report ' || (select title from fin_expense_reports where id = p_report_id), 'expense', v_lines);
  insert into fin_source_postings (company_id, source_type, source_id, entry_id, kind)
    values (v_company, 'expense_report', p_report_id, v_entry, 'issue');
  update fin_expense_reports set status = 'approved', approved_by = auth.uid(), approved_at = now(),
    posted_entry_id = v_entry where id = p_report_id;
  return v_entry;
end $function$;

-- fin_cash_forecast: 4 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_cash_forecast(p_days integer DEFAULT 90)
 RETURNS TABLE(day date, inflow numeric, outflow numeric, closing_cash numeric, is_negative boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_co uuid; v_cash numeric(19,4);
begin
  v_co := auth_company_id();
  if not fin_can_view() then
    raise exception 'Not authorized to view the cash forecast';
  end if;
  if p_days < 1 or p_days > 365 then
    raise exception 'The forecast horizon must be between 1 and 365 days';
  end if;

  select coalesce(cash_now, 0) into v_cash from fin_cash_today where company_id = v_co;
  v_cash := coalesce(v_cash, 0);

  return query
  with days as (
    select generate_series(fin_company_today(v_co), fin_company_today(v_co) + (p_days - 1), interval '1 day')::date as d
  ),
  moves as (
    -- An obligation whose date has already PASSED and is still unpaid has NOT gone away. It is pulled to
    -- today rather than dropped. An overdue bill is more urgent than a future one, and a forecast that
    -- silently discarded it would show the company holding cash it does not have.
    select greatest(c.expected_on, fin_company_today(v_co)) as d,
           sum(case when c.direction = 'inflow'  then c.amount else 0 end) as inn,
           sum(case when c.direction = 'outflow' then c.amount else 0 end) as outt
      from fin_cash_commitments_net c
     where c.company_id  = v_co
       and c.expected_on <= fin_company_today(v_co) + (p_days - 1)
     group by 1
  ),
  daily as (
    select d.d,
           coalesce(m.inn,  0) as inn,
           coalesce(m.outt, 0) as outt
      from days d
      left join moves m on m.d = d.d
  )
  -- The running balance is a plain cumulative window: today's cash, plus every net movement up to and
  -- including this day. Written the obvious way on purpose — a balance nobody can read is a balance nobody
  -- can check, and this is the number a founder will make a hiring decision against.
  select dd.d,
         dd.inn::numeric(19,4),
         dd.outt::numeric(19,4),
         (v_cash + sum(dd.inn - dd.outt) over (order by dd.d
                                               rows between unbounded preceding and current row)
         )::numeric(19,4) as closing_cash,
         (v_cash + sum(dd.inn - dd.outt) over (order by dd.d
                                               rows between unbounded preceding and current row)
         ) < 0 as is_negative
    from daily dd
   order by dd.d;
end $function$;

-- fin_delegated_from: 1 use(s) of the database date now read the company day (d.company_id).
CREATE OR REPLACE FUNCTION public.fin_delegated_from(p_user uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.delegator_id
    from fin_approval_delegations d
   where d.company_id  = auth_company_id()
     and d.delegate_id = p_user
     and d.revoked_at is null
     and fin_company_today(d.company_id) between d.starts_on and d.ends_on;
$function$;

-- fin_enforce_expense_policy: 1 use(s) of the database date now read the company day (NEW.company_id).
CREATE OR REPLACE FUNCTION public.fin_enforce_expense_policy()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p record; v_gross numeric(19,4);
begin
  -- The policy is checked against the GROSS line (what the company actually pays out), consistent with
  -- how 0157's approval limit is checked. A net-only check would let tax push a claim past its cap.
  v_gross := coalesce(NEW.amount, 0) + coalesce(NEW.tax_amount, 0);

  -- Most specific wins: an ACCOUNT-bound policy beats a CATEGORY-bound one. Effective as of the expense
  -- date (not today) so a later policy change does not retroactively break an older legitimate claim.
  select * into p
    from fin_expense_policies
   where company_id = NEW.company_id
     and is_active
     and effective_from <= coalesce(NEW.expense_date, fin_company_today(NEW.company_id))
     and (
          (account_id is not null and account_id = NEW.account_id)
       or (account_id is null and category is not null and category = NEW.category)
     )
   order by (account_id is not null) desc, effective_from desc
   limit 1;

  if not found then
    return NEW;                                  -- no policy binds this line
  end if;

  if p.is_disallowed then
    raise exception 'Expense policy: % is not reimbursable', coalesce(NEW.category, 'this category');
  end if;

  if p.max_amount is not null and v_gross > p.max_amount then
    raise exception 'Expense policy: % exceeds the limit of % for %',
      v_gross, p.max_amount, coalesce(NEW.category, 'this category');
  end if;

  if p.requires_receipt_above is not null
     and v_gross > p.requires_receipt_above
     and (NEW.receipt_url is null or btrim(NEW.receipt_url) = '')
  then
    raise exception 'Expense policy: a receipt is required for amounts above %', p.requires_receipt_above;
  end if;

  return NEW;
end $function$;

-- fin_execute_payment_schedule: 1 use(s) of the database date now read the company day (v_company).
CREATE OR REPLACE FUNCTION public.fin_execute_payment_schedule(p_schedule_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v_status text; v_bill uuid; v_amount numeric(19,4); v_cash text; v_date date;
        v_payment uuid;
begin
  if not fin_can_approve() then raise exception 'Not authorized to execute payments'; end if;

  -- Lock the SCHEDULE first: two concurrent executions of the same instruction must not both pass the
  -- status guard (row-lock class — same discipline as 0127/0132/0152/0153).
  select company_id, status, bill_id, amount, cash_code, scheduled_date
    into v_company, v_status, v_bill, v_amount, v_cash, v_date
    from fin_payment_schedules where id = p_schedule_id for update;

  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Payment schedule not found in your company';
  end if;
  if v_status <> 'scheduled' then
    raise exception 'Only a scheduled payment can be executed (current: %)', v_status;
  end if;

  -- The single posting path. fin_pay_bill locks the BILL, re-checks cumulative over-payment, posts
  -- Dr AP / Cr Cash, and marks the bill paid when fully covered. We do not duplicate any of that here.
  v_payment := fin_pay_bill(v_bill, v_amount, fin_company_today(v_company), v_cash);

  update fin_payment_schedules
     set status = 'executed', executed_at = now(), payment_id = v_payment
   where id = p_schedule_id;

  return v_payment;
end $function$;

-- fin_init_company: 3 use(s) of the database date now read the company day (v_company).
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

-- fin_integrity_check: 1 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_integrity_check()
 RETURNS TABLE(check_name text, passed boolean, detail text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_co uuid;
begin
  v_co := auth_company_id();
  if not fin_can_view() then
    raise exception 'Not authorized to run the integrity check';
  end if;

  -- 1 · THE TRIAL BALANCE BALANCES.
  -- The one invariant the whole double-entry system rests on. If this fails, every report in the product is
  -- wrong and none of them will say so.
  return query
  select 'Trial balance balances'::text,
         coalesce(abs(sum(l.base_debit) - sum(l.base_credit)) < 0.005, true),
         case when coalesce(abs(sum(l.base_debit) - sum(l.base_credit)) < 0.005, true)
              then 'Debits equal credits across every posted entry.'
              else 'OUT BY ' || to_char(abs(sum(l.base_debit) - sum(l.base_credit)), 'FM999,999,990.00')
                   || '. The ledger does not balance. Every report in this product is currently wrong, and '
                   || 'none of them will tell you so.'
         end
    from fin_journal_lines l
    join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
   where l.company_id = v_co;

  -- 2 · EVERY POSTED ENTRY BALANCES ON ITS OWN.
  -- The whole ledger can balance while individual entries do not — two opposite errors cancelling out. That
  -- is arguably worse than a single imbalance, because check 1 would pass and report perfect health.
  return query
  select 'Every entry balances individually'::text,
         count(*) = 0,
         case when count(*) = 0
              then 'Each posted entry has equal debits and credits.'
              else count(*)::text || ' posted entries do not balance internally. The ledger total may still '
                   || 'be correct — two opposite errors cancel — which is WORSE, because the trial balance '
                   || 'would report perfect health.'
         end
    from (
      select l.entry_id
        from fin_journal_lines l
        join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
       where l.company_id = v_co
       group by l.entry_id
      having abs(sum(l.base_debit) - sum(l.base_credit)) >= 0.005
    ) bad;

  -- 3 · NO ORPHANED LINES.
  -- A journal line whose entry vanished is money in the ledger that belongs to no transaction. FKs prevent
  -- this; a bad restore does not respect FKs it never replayed.
  return query
  select 'No orphaned journal lines'::text,
         count(*) = 0,
         case when count(*) = 0
              then 'Every line belongs to an entry.'
              else count(*)::text || ' journal lines have no parent entry — money in the ledger belonging '
                   || 'to no transaction.'
         end
    from fin_journal_lines l
   where l.company_id = v_co
     and not exists (select 1 from fin_journal_entries e where e.id = l.entry_id);

  -- 4 · CLOSED PERIODS ARE STILL CLOSED.
  -- A closed period is a promise to everyone who has already reported on it. An entry appearing inside one
  -- means someone (or something) wrote history after it was signed.
  return query
  select 'No entries inside a closed period'::text,
         count(*) = 0,
         case when count(*) = 0
              then 'Closed periods contain no new activity.'
              else count(*)::text || ' entries sit inside a CLOSED period. History has been rewritten after '
                   || 'it was reported on.'
         end
    from fin_journal_entries e
    join fin_periods p on p.id = e.period_id
   where e.company_id = v_co
     and p.status in ('closed','locked')
     and e.created_at > p.closed_at;

  -- 5 · THE AUDIT LOG IS INTACT.
  -- It is append-only by trigger. Zero rows against a non-empty ledger means the log was truncated, or
  -- never replayed by the restore — and the audit trail is the one thing you cannot reconstruct afterwards.
  return query
  select 'Audit trail present'::text,
         (select count(*) from fin_audit_log where company_id = v_co) > 0
           or (select count(*) from fin_journal_entries where company_id = v_co) = 0,
         case when (select count(*) from fin_audit_log where company_id = v_co) > 0
                or (select count(*) from fin_journal_entries where company_id = v_co) = 0
              then 'The audit log has entries.'
              else 'THE AUDIT LOG IS EMPTY but the ledger is not. The trail was lost — and unlike the '
                   || 'balances, it cannot be reconstructed from anything.'
         end;

  -- 6 · EVERY SUBLEDGER DOCUMENT THAT CLAIMS TO BE POSTED HAS ITS POSTED ENTRY (0582: every kind, not bills only).
  -- An approved bill with no journal entry is an expense the P&L has never heard of. The books balance
  -- perfectly without it — that is exactly why nothing else would notice. The same holds for a sent invoice,
  -- an issued credit note, an approved expense report, a posted payroll run, a receipt and a payment: each is
  -- written with its entry in one statement, so a missing or unposted entry means the record was damaged.
  return query
  with missing as (
    select 'bills' as kind from fin_bills d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and d.status in ('approved','paid') and e.id is null
    union all
    select 'invoices' from fin_invoices d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and d.status in ('sent','paid') and e.id is null
    union all
    select 'credit notes' from fin_credit_notes d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and d.status = 'issued' and e.id is null
    union all
    select 'expense reports' from fin_expense_reports d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and d.status in ('approved','reimbursed') and e.id is null
    union all
    select 'payroll runs' from fin_payroll_runs d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and d.status = 'posted' and e.id is null
    union all
    select 'receipts' from fin_receipts d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and e.id is null
    union all
    select 'payments' from fin_payments d left join fin_journal_entries e on e.id = d.posted_entry_id and e.status = 'posted'
     where d.company_id = v_co and e.id is null
  ),
  by_kind as (select kind, count(*) n from missing group by kind)
  select 'Posted documents have their ledger entries'::text,
         not exists (select 1 from by_kind),
         case when not exists (select 1 from by_kind)
              then 'Every approved bill, sent invoice, issued credit note, approved expense report, posted payroll run, receipt and payment is reflected in the ledger.'
              else (select string_agg(n::text || ' ' || kind, ', ' order by kind) from by_kind)
                   || ' have no posted entry. Those amounts do not exist in the ledger — and the books BALANCE '
                   || 'without them, which is why nothing else would notice.'
         end;

  -- 7 · NO FUTURE-DATED POSTINGS.
  -- Not a corruption signature, but a common restore artifact (clock skew) and a common data-entry error —
  -- and a future-dated entry silently inflates the current period.
  return query
  select 'No entries dated in the future'::text,
         count(*) = 0,
         case when count(*) = 0
              then 'No posted entry is dated after today.'
              else count(*)::text || ' posted entries are dated in the FUTURE, inflating the current period.'
         end
    from fin_journal_entries e
   where e.company_id = v_co
     and e.status = 'posted'
     and e.entry_date > fin_company_today(v_co);
end $function$;

-- fin_live_delegators: 1 use(s) of the database date now read the company day (p_company).
CREATE OR REPLACE FUNCTION public.fin_live_delegators(p_company uuid, p_user uuid)
 RETURNS TABLE(delegator_id uuid, role text, approval_limit numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select d.delegator_id, fin_role_of(p_company, d.delegator_id),
         (select r.approval_limit from fin_roles r where r.company_id = p_company and r.user_id = d.delegator_id)
    from fin_approval_delegations d
   where d.company_id  = p_company
     and d.delegate_id = p_user
     and d.revoked_at is null
     and fin_company_today(p_company) between d.starts_on and d.ends_on;
$function$;

-- fin_mileage_rate_for: 1 use(s) of the database date now read the company day (p_company).
CREATE OR REPLACE FUNCTION public.fin_mileage_rate_for(p_company uuid, p_date date, p_unit text DEFAULT 'km'::text)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select rate_per_unit from fin_mileage_rates
   where company_id = p_company and unit = coalesce(p_unit,'km')
     and effective_from <= coalesce(p_date, fin_company_today(p_company))
   order by effective_from desc
   limit 1;
$function$;

-- fin_per_diem_rate_for: 1 use(s) of the database date now read the company day (p_company).
CREATE OR REPLACE FUNCTION public.fin_per_diem_rate_for(p_company uuid, p_date date, p_jurisdiction text DEFAULT 'default'::text)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select daily_rate from fin_per_diem_rates
   where company_id = p_company
     and jurisdiction = coalesce(p_jurisdiction,'default')
     and effective_from <= coalesce(p_date, fin_company_today(p_company))
   order by effective_from desc
   limit 1;
$function$;

-- fin_receive_inventory: 1 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_receive_inventory(p_item uuid, p_qty numeric, p_unit_cost numeric, p_period uuid, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_co uuid; v_qty numeric(19,4); v_avg numeric(19,4); v_new_avg numeric(19,4);
  v_asset uuid; v_ap uuid; v_entry uuid;
begin
  if p_qty <= 0 then raise exception 'Received quantity must be positive'; end if;
  if not fin_can_enter() then raise exception 'Not authorized to receive inventory'; end if;

  -- ROW LOCK. Two concurrent receipts would otherwise both read the same qty/avg and the second would
  -- overwrite the first's re-averaging — the ledger would hold a cost that no sequence of events produced.
  select company_id, qty_on_hand, avg_cost, asset_account_id
    into v_co, v_qty, v_avg, v_asset
    from fin_inventory_items where id = p_item for update;

  if v_co is null or v_co <> auth_company_id() then
    raise exception 'Inventory item not found in your company';
  end if;

  -- WEIGHTED AVERAGE. The whole method, in one line, in SQL (§3: never float).
  v_new_avg := round(((v_qty * v_avg) + (p_qty * p_unit_cost)) / (v_qty + p_qty), 4);

  v_asset := coalesce(v_asset, fin_account_by_code(v_co, '1300'));
  v_ap    := fin_account_by_code(v_co, '2000');   -- Accounts Payable

  -- Dr Inventory / Cr Accounts Payable. The asset exists the moment it arrives, not when it is paid for.
  v_entry := fin_post_system_entry(
    v_co, fin_company_today(v_co), p_period,
    'Inventory receipt',
    'inventory_receipt:' || p_item::text,
    jsonb_build_array(
      jsonb_build_object('account_id', v_asset, 'debit',  round(p_qty * p_unit_cost, 4), 'credit', 0,
                         'memo', 'Stock received'),
      jsonb_build_object('account_id', v_ap,    'debit', 0, 'credit', round(p_qty * p_unit_cost, 4),
                         'memo', 'Owed to supplier')
    )
  );

  update fin_inventory_items
     set qty_on_hand = v_qty + p_qty,
         avg_cost    = v_new_avg
   where id = p_item;

  insert into fin_inventory_movements (company_id, item_id, kind, qty, unit_cost, avg_after, entry_id, reason)
       values (v_co, p_item, 'receipt', p_qty, p_unit_cost, v_new_avg, v_entry, p_reason);

  return v_entry;
end $function$;

-- fin_record_dunning_action: 1 use(s) of the database date now read the company day (v_company).
CREATE OR REPLACE FUNCTION public.fin_record_dunning_action(p_invoice_id uuid, p_stage integer, p_channel text DEFAULT 'email'::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v_due date; v_id uuid;
begin
  if not fin_can_enter() then raise exception 'Not authorized to record collections actions'; end if;
  select company_id, due_date into v_company, v_due from fin_invoices where id = p_invoice_id;
  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Invoice not found in your company';
  end if;
  if p_stage is null or p_stage < 1 then raise exception 'Dunning stage must be >= 1'; end if;

  insert into fin_dunning_events (company_id, invoice_id, stage, channel, note, days_overdue, actor)
    values (v_company, p_invoice_id, p_stage, coalesce(p_channel,'email'), p_note,
            greatest(0, (fin_company_today(v_company) - v_due))::int, auth.uid())
    returning id into v_id;
  return v_id;
end $function$;

-- fin_record_report_delivery: 1 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_record_report_delivery(p_schedule uuid, p_status text, p_detail text DEFAULT NULL::text, p_rows integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_co uuid; v_cad text; v_next date; v_anchor int; v_month date; v_last int;
begin
  select company_id, cadence, next_run_on, coalesce(anchor_day, extract(day from next_run_on)::int)
    into v_co, v_cad, v_next, v_anchor
    from fin_report_schedules where id = p_schedule for update;
  if v_co is null then
    raise exception 'Schedule not found';
  end if;

  insert into fin_report_deliveries (company_id, schedule_id, status, detail, row_count)
    values (v_co, p_schedule, p_status, p_detail, p_rows);

  -- Advance from the SCHEDULED date, never from today (a late worker must not drift the schedule), and keep
  -- going until the date is in the future, so a schedule that fell behind sends once, not once per day.
  loop
    if v_cad = 'weekly' then
      v_next := v_next + 7;
    else
      v_month := (date_trunc('month', v_next) + case v_cad when 'monthly' then interval '1 month' else interval '3 months' end)::date;
      v_last  := extract(day from (v_month + interval '1 month' - interval '1 day'))::int;
      v_next  := v_month + (least(v_anchor, v_last) - 1);
    end if;
    exit when v_next > fin_company_today(v_co);
  end loop;

  update fin_report_schedules set next_run_on = v_next where id = p_schedule;
end $function$;

-- fin_reimburse_expense_report: 2 use(s) of the database date now read the company day (v_company).
CREATE OR REPLACE FUNCTION public.fin_reimburse_expense_report(p_report_id uuid, p_cash_code text DEFAULT '1000'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v_status text; v_base char(3); v_period uuid; v_pay uuid; v_cash uuid; v_total numeric(19,4); v_entry uuid;
begin
  if not fin_can_approve() then raise exception 'Not authorized to reimburse'; end if;
  -- for update: serialize concurrent reimbursements so the same report can't be paid out twice (0153).
  select company_id, status into v_company, v_status from fin_expense_reports where id = p_report_id for update;
  if v_company is null or v_company <> auth_company_id() then raise exception 'Report not found in your company'; end if;
  if v_status <> 'approved' then raise exception 'Only an approved report can be reimbursed (current: %)', v_status; end if;

  select base_currency into v_base from fin_settings where company_id = v_company;
  select id into v_period from fin_periods where company_id = v_company and status = 'open'
    and fin_company_today(v_company) between start_date and end_date order by start_date desc limit 1;
  if v_period is null then raise exception 'No OPEN period covers today'; end if;

  v_pay  := fin_account_by_code(v_company, '2200');
  v_cash := fin_account_by_code(v_company, p_cash_code);
  if v_pay is null or v_cash is null then raise exception 'Payable (2200) or cash (%) account missing', p_cash_code; end if;
  select coalesce(sum(amount + tax_amount),0) into v_total from fin_expense_items where report_id = p_report_id;

  v_entry := fin_post_system_entry(v_company, fin_company_today(v_company), v_period,
    'Reimbursement: ' || (select title from fin_expense_reports where id = p_report_id), 'payment',
    jsonb_build_array(
      jsonb_build_object('account_id', v_pay,  'debit', v_total, 'credit', 0, 'currency', v_base, 'memo', 'Reimbursement settled'),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_total, 'currency', v_base, 'memo', 'Cash out')
    ));
  insert into fin_source_postings (company_id, source_type, source_id, entry_id, kind)
    values (v_company, 'expense_report', p_report_id, v_entry, 'payment');
  update fin_expense_reports set status = 'reimbursed', reimbursed_at = now() where id = p_report_id;
  return v_entry;
end $function$;

-- fin_run_due_recurring: 1 use(s) of the database date now read the company day (auth_company_id()).
CREATE OR REPLACE FUNCTION public.fin_run_due_recurring()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t record; v_n int := 0;
begin
  for v_t in
    select id from fin_recurring_bills
    where company_id = auth_company_id() and is_active and next_date <= fin_company_today(auth_company_id())
  loop
    perform fin_generate_recurring_bill(v_t.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;

-- fin_run_report: 10 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_run_report(p_id uuid)
 RETURNS TABLE(label text, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d fin_report_definitions;
  v_from date; v_to date; v_co uuid;
begin
  v_co := auth_company_id();

  select * into d from fin_report_definitions where id = p_id and company_id = v_co;
  if d.id is null then
    raise exception 'Report not found in your company';
  end if;
  if not fin_can_view() then
    raise exception 'Not authorized to view finance reports';
  end if;

  -- Resolve the relative window at RUN time, not at save time.
  select case d.period
           when 'this_month'   then date_trunc('month', fin_company_today(v_co))
           when 'last_month'   then date_trunc('month', fin_company_today(v_co)) - interval '1 month'
           when 'this_quarter' then date_trunc('quarter', fin_company_today(v_co))
           when 'last_quarter' then date_trunc('quarter', fin_company_today(v_co)) - interval '3 months'
           when 'this_year'    then date_trunc('year', fin_company_today(v_co))
           when 'last_year'    then date_trunc('year', fin_company_today(v_co)) - interval '1 year'
           else date '1900-01-01'
         end::date
    into v_from;

  select case d.period
           when 'last_month'   then (date_trunc('month', fin_company_today(v_co)) - interval '1 day')::date
           when 'last_quarter' then (date_trunc('quarter', fin_company_today(v_co)) - interval '1 day')::date
           when 'last_year'    then (date_trunc('year', fin_company_today(v_co)) - interval '1 day')::date
           else fin_company_today(v_co)
         end
    into v_to;

  -- closing_balance ignores the window's start: a balance is cumulative from the beginning of the ledger.
  -- Applying a date range to it would produce a "balance" that is really a movement — a number that looks
  -- like a balance sheet figure and is not one.
  if d.measure = 'closing_balance' then
    v_from := date '1900-01-01';
  end if;

  return query
  select
    case d.group_by
      when 'account'      then a.code || ' ' || a.name
      when 'account_type' then a.type
      when 'cost_center'  then coalesce(cc.name, 'Unassigned')
      when 'project'      then coalesce(pr.name, 'Unassigned')
      when 'month'        then to_char(e.entry_date, 'YYYY-MM')
      when 'vendor'       then coalesce(vn.name, 'None')
      when 'customer'     then coalesce(cu.name, 'None')
    end::text as label,
    case d.measure
      when 'debit'  then sum(l.base_debit)
      when 'credit' then sum(l.base_credit)
      -- 'net' and 'closing_balance' are both signed by the account's NORMAL side. Without this, expenses
      -- and revenue would carry opposite signs in the same column and a reader would silently compare them
      -- as if they were like quantities.
      else sum(
        case when a.normal_balance = 'debit'
             then l.base_debit  - l.base_credit
             else l.base_credit - l.base_debit
        end)
    end::numeric(19,4) as amount
  from fin_journal_lines l
  join fin_journal_entries e on e.id = l.entry_id
  join fin_accounts a        on a.id = l.account_id
  left join fin_cost_centers cc on cc.id = l.cost_center_id
  left join fin_projects     pr on pr.id = l.project_id
  -- Vendor/customer are reached through fin_source_postings (0122) — the entry does NOT carry a bill or
  -- invoice id of its own. Joining a column that does not exist is exactly the class of error that only
  -- surfaces at apply time, so these joins were written against the schema, not from memory.
  left join fin_source_postings sp_b on sp_b.entry_id = e.id and sp_b.source_type = 'ap_bill'
  left join fin_bills           b    on b.id  = sp_b.source_id
  left join fin_vendors         vn   on vn.id = b.vendor_id
  left join fin_source_postings sp_i on sp_i.entry_id = e.id and sp_i.source_type = 'ar_invoice'
  left join fin_invoices        iv   on iv.id = sp_i.source_id
  left join fin_customers       cu   on cu.id = iv.customer_id
  where l.company_id = v_co                 -- HARD-WIRED. Not a parameter. Not substitutable.
    and e.status     = 'posted'
    and e.entry_date between v_from and v_to
    and (d.account_type is null or a.type = d.account_type)
  group by 1
  having sum(l.base_debit) <> 0 or sum(l.base_credit) <> 0
  order by 2 desc;
end $function$;

-- fin_runway: 1 use(s) of the database date now read the company day (auth_company_id()).
CREATE OR REPLACE FUNCTION public.fin_runway()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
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
      and e.entry_date >= (fin_company_today(auth_company_id()) - interval '3 months')
  )
  select jsonb_build_object(
    'cash_on_hand', (select v from cash),
    'monthly_burn', (select monthly from burn),
    'runway_months', case when (select monthly from burn) > 0
                          then round((select v from cash) / (select monthly from burn), 1)
                          else null end
  );
$function$;

-- fin_sell_inventory: 1 use(s) of the database date now read the company day (v_co).
CREATE OR REPLACE FUNCTION public.fin_sell_inventory(p_item uuid, p_qty numeric, p_period uuid, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_co uuid; v_qty numeric(19,4); v_avg numeric(19,4);
  v_asset uuid; v_cogs uuid; v_entry uuid; v_cost numeric(19,4);
  v_sku text;
begin
  if p_qty <= 0 then raise exception 'Sold quantity must be positive'; end if;
  if not fin_can_enter() then raise exception 'Not authorized to record a sale of inventory'; end if;

  select company_id, qty_on_hand, avg_cost, asset_account_id, cogs_account_id, sku
    into v_co, v_qty, v_avg, v_asset, v_cogs, v_sku
    from fin_inventory_items where id = p_item for update;   -- row lock: see the header

  if v_co is null or v_co <> auth_company_id() then
    raise exception 'Inventory item not found in your company';
  end if;

  -- ── THE REFUSAL ──
  -- We will not sell stock that does not exist. Posting it anyway would drive the inventory asset negative
  -- and compute COGS against an average cost of stock that never existed — a fabricated number, in the
  -- ledger, permanently. The books would balance. The warehouse would be short.
  if p_qty > v_qty then
    raise exception 'Only % of % are on hand — you cannot sell %. Receive the stock first, or record an adjustment if the count is wrong.',
      v_qty, v_sku, p_qty;
  end if;

  v_cost  := round(p_qty * v_avg, 4);
  v_asset := coalesce(v_asset, fin_account_by_code(v_co, '1300'));
  v_cogs  := coalesce(v_cogs,  fin_account_by_code(v_co, '5000'));

  -- Dr COGS / Cr Inventory. This is ONLY the cost side. The revenue side is the invoice's own entry — the
  -- two are separate postings against the same event, and the caller must post both.
  v_entry := fin_post_system_entry(
    v_co, fin_company_today(v_co), p_period,
    'Cost of goods sold',
    'inventory_sale:' || p_item::text,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cogs,  'debit', v_cost, 'credit', 0, 'memo', 'COGS'),
      jsonb_build_object('account_id', v_asset, 'debit', 0, 'credit', v_cost, 'memo', 'Stock sold')
    )
  );

  update fin_inventory_items set qty_on_hand = v_qty - p_qty where id = p_item;

  insert into fin_inventory_movements (company_id, item_id, kind, qty, unit_cost, avg_after, entry_id, reason)
       values (v_co, p_item, 'sale', -p_qty, v_avg, v_avg, v_entry, p_reason);

  return v_entry;
end $function$;

-- fin_ap_aging: 1 use(s).
create or replace view fin_ap_aging with (security_invoker = true) as
 SELECT b.company_id,
    b.id AS bill_id,
    b.bill_number,
    b.vendor_id,
    v.name AS vendor_name,
    b.bill_date,
    b.due_date,
    (( SELECT COALESCE(sum((l.amount + l.tax_amount)), (0)::numeric) AS "coalesce"
           FROM fin_bill_lines l
          WHERE (l.bill_id = b.id)) - ( SELECT COALESCE(sum(p.amount), (0)::numeric) AS "coalesce"
           FROM fin_payments p
          WHERE (p.bill_id = b.id))) AS outstanding,
        CASE
            WHEN (b.due_date IS NULL) THEN NULL::integer
            ELSE (fin_company_today(b.company_id) - b.due_date)
        END AS days_overdue
   FROM (fin_bills b
     JOIN fin_vendors v ON ((v.id = b.vendor_id)))
  WHERE (b.status = 'approved'::text);

-- fin_ar_aging: 1 use(s).
create or replace view fin_ar_aging with (security_invoker = true) as
 SELECT i.company_id,
    i.id AS invoice_id,
    i.invoice_number,
    i.customer_id,
    c.name AS customer_name,
    i.invoice_date,
    i.due_date,
    ((( SELECT COALESCE(sum((l.amount + l.tax_amount)), (0)::numeric) AS "coalesce"
           FROM fin_invoice_lines l
          WHERE (l.invoice_id = i.id)) - ( SELECT COALESCE(sum(r.amount), (0)::numeric) AS "coalesce"
           FROM fin_receipts r
          WHERE (r.invoice_id = i.id))) - ( SELECT COALESCE(sum((cl.amount + cl.tax_amount)), (0)::numeric) AS "coalesce"
           FROM (fin_credit_note_lines cl
             JOIN fin_credit_notes cn ON ((cn.id = cl.credit_note_id)))
          WHERE ((cn.invoice_id = i.id) AND (cn.status = 'issued'::text)))) AS outstanding,
        CASE
            WHEN (i.due_date IS NULL) THEN NULL::integer
            ELSE (fin_company_today(i.company_id) - i.due_date)
        END AS days_overdue
   FROM (fin_invoices i
     JOIN fin_customers c ON ((c.id = i.customer_id)))
  WHERE (i.status = 'sent'::text);

-- fin_cash_gap: 1 use(s).
create or replace view fin_cash_gap with (security_invoker = true) as
 WITH horizon AS (
         SELECT c.company_id,
            sum(
                CASE
                    WHEN (c.direction = 'inflow'::text) THEN c.amount
                    ELSE (0)::numeric
                END) AS committed_in,
            sum(
                CASE
                    WHEN (c.direction = 'outflow'::text) THEN c.amount
                    ELSE (0)::numeric
                END) AS committed_out
           FROM fin_cash_commitments_net c
          WHERE (c.expected_on <= (fin_company_today(c.company_id) + 90))
          GROUP BY c.company_id
        )
 SELECT t.company_id,
    t.cash_now,
    COALESCE(h.committed_in, (0)::numeric) AS committed_in,
    COALESCE(h.committed_out, (0)::numeric) AS committed_out,
    (((COALESCE(h.committed_out, (0)::numeric) - COALESCE(h.committed_in, (0)::numeric)) - t.cash_now))::numeric(19,4) AS gap
   FROM (fin_cash_today t
     LEFT JOIN horizon h ON ((h.company_id = t.company_id)));

-- fin_dunning_worklist: 3 use(s).
create or replace view fin_dunning_worklist with (security_invoker = true) as
 WITH outstanding AS (
         SELECT i.id,
            i.company_id,
            i.invoice_number,
            i.customer_id,
            i.due_date,
            i.currency,
            i.status,
            ((( SELECT COALESCE(sum((l.amount + l.tax_amount)), (0)::numeric) AS "coalesce"
                   FROM fin_invoice_lines l
                  WHERE (l.invoice_id = i.id)) - ( SELECT COALESCE(sum(r.amount), (0)::numeric) AS "coalesce"
                   FROM fin_receipts r
                  WHERE (r.invoice_id = i.id))) - ( SELECT COALESCE(sum((cl.amount + cl.tax_amount)), (0)::numeric) AS "coalesce"
                   FROM (fin_credit_note_lines cl
                     JOIN fin_credit_notes cn ON ((cn.id = cl.credit_note_id)))
                  WHERE ((cn.invoice_id = i.id) AND (cn.status = 'issued'::text)))) AS outstanding
           FROM fin_invoices i
          WHERE (i.status = 'sent'::text)
        )
 SELECT o.id AS invoice_id,
    o.company_id,
    o.invoice_number,
    o.customer_id,
    c.name AS customer_name,
    o.due_date,
    o.currency,
    o.outstanding,
    GREATEST(0, (fin_company_today(o.company_id) - o.due_date)) AS days_overdue,
    ( SELECT max(p.stage) AS max
           FROM fin_dunning_policies p
          WHERE ((p.company_id = o.company_id) AND p.is_active AND ((fin_company_today(o.company_id) - o.due_date) >= p.days_overdue))) AS stage_due,
    ( SELECT max(e.stage) AS max
           FROM fin_dunning_events e
          WHERE (e.invoice_id = o.id)) AS stage_actioned,
    ( SELECT max(e.acted_at) AS max
           FROM fin_dunning_events e
          WHERE (e.invoice_id = o.id)) AS last_action_at
   FROM (outstanding o
     LEFT JOIN fin_customers c ON ((c.id = o.customer_id)))
  WHERE ((o.outstanding > (0)::numeric) AND (o.due_date < fin_company_today(o.company_id)));

-- fin_kpis: 2 use(s).
create or replace view fin_kpis with (security_invoker = true) as
 WITH base AS (
         SELECT c.id AS company_id,
            ((fin_company_today(c.id) - '1 year'::interval))::date AS win_from,
            fin_company_today(c.id) AS win_to
           FROM companies c
        ), amounts AS (
         SELECT b.company_id,
            b.win_from,
            b.win_to,
            COALESCE(sum(
                CASE
                    WHEN (a.type = 'revenue'::text) THEN (l.base_credit - l.base_debit)
                    ELSE (0)::numeric
                END), (0)::numeric) AS revenue,
            COALESCE(sum(
                CASE
                    WHEN (a.type = 'expense'::text) THEN (l.base_debit - l.base_credit)
                    ELSE (0)::numeric
                END), (0)::numeric) AS expenses,
            COALESCE(sum(
                CASE
                    WHEN ((a.type = 'expense'::text) AND ((COALESCE(a.subtype, ''::text) = 'cogs'::text) OR (a.code ~~ '5%'::text))) THEN (l.base_debit - l.base_credit)
                    ELSE (0)::numeric
                END), (0)::numeric) AS cogs,
            bool_or(((a.type = 'expense'::text) AND ((COALESCE(a.subtype, ''::text) = 'cogs'::text) OR (a.code ~~ '5%'::text)))) AS has_cogs
           FROM (((base b
             JOIN fin_journal_entries e ON (((e.company_id = b.company_id) AND (e.status = 'posted'::text) AND (e.source IS DISTINCT FROM 'close'::text) AND ((e.entry_date >= b.win_from) AND (e.entry_date <= b.win_to)))))
             JOIN fin_journal_lines l ON ((l.entry_id = e.id)))
             JOIN fin_accounts a ON ((a.id = l.account_id)))
          GROUP BY b.company_id, b.win_from, b.win_to
        ), cash_now AS (
         SELECT cf.company_id,
            COALESCE(sum((l.base_debit - l.base_credit)), (0)::numeric) AS cash_balance
           FROM ((fin_cash_accounts cf
             JOIN fin_journal_lines l ON ((l.account_id = cf.id)))
             JOIN fin_journal_entries e ON (((e.id = l.entry_id) AND (e.status = 'posted'::text))))
          GROUP BY cf.company_id
        ), receivables AS (
         SELECT i.company_id,
            COALESCE(sum(((( SELECT COALESCE(sum((il.amount + il.tax_amount)), (0)::numeric) AS "coalesce"
                   FROM fin_invoice_lines il
                  WHERE (il.invoice_id = i.id)) - ( SELECT COALESCE(sum(r.amount), (0)::numeric) AS "coalesce"
                   FROM fin_receipts r
                  WHERE (r.invoice_id = i.id))) - ( SELECT COALESCE(sum((cl.amount + cl.tax_amount)), (0)::numeric) AS "coalesce"
                   FROM (fin_credit_note_lines cl
                     JOIN fin_credit_notes cn_1 ON ((cn_1.id = cl.credit_note_id)))
                  WHERE ((cn_1.invoice_id = i.id) AND (cn_1.status = 'issued'::text))))), (0)::numeric) AS ar_outstanding
           FROM fin_invoices i
          WHERE (i.status = 'sent'::text)
          GROUP BY i.company_id
        )
 SELECT am.company_id,
    am.win_from,
    am.win_to,
    am.revenue,
    am.expenses,
    (am.revenue - am.expenses) AS net_profit,
    COALESCE(cn.cash_balance, (0)::numeric) AS cash_balance,
    COALESCE(rc.ar_outstanding, (0)::numeric) AS ar_outstanding,
        CASE
            WHEN ((am.expenses - am.revenue) > (0)::numeric) THEN round(((am.expenses - am.revenue) / 12.0), 4)
            ELSE NULL::numeric
        END AS monthly_burn,
        CASE
            WHEN (((am.expenses - am.revenue) > (0)::numeric) AND (COALESCE(cn.cash_balance, (0)::numeric) > (0)::numeric)) THEN round((COALESCE(cn.cash_balance, (0)::numeric) / NULLIF(((am.expenses - am.revenue) / 12.0), (0)::numeric)), 1)
            ELSE NULL::numeric
        END AS runway_months,
        CASE
            WHEN (am.revenue > (0)::numeric) THEN round((COALESCE(rc.ar_outstanding, (0)::numeric) / NULLIF((am.revenue / 365.0), (0)::numeric)), 1)
            ELSE NULL::numeric
        END AS dso_days,
        CASE
            WHEN (am.has_cogs AND (am.revenue > (0)::numeric)) THEN round((((am.revenue - am.cogs) / NULLIF(am.revenue, (0)::numeric)) * (100)::numeric), 1)
            ELSE NULL::numeric
        END AS gross_margin_pct,
        CASE
            WHEN (am.revenue > (0)::numeric) THEN round((((am.revenue - am.expenses) / NULLIF(am.revenue, (0)::numeric)) * (100)::numeric), 1)
            ELSE NULL::numeric
        END AS net_margin_pct,
    am.has_cogs AS cogs_tracked
   FROM ((amounts am
     LEFT JOIN cash_now cn ON ((cn.company_id = am.company_id)))
     LEFT JOIN receivables rc ON ((rc.company_id = am.company_id)));

-- fin_payments_due: 1 use(s).
create or replace view fin_payments_due with (security_invoker = true) as
 SELECT s.id,
    s.company_id,
    s.bill_id,
    s.scheduled_date,
    s.amount,
    s.status,
    s.cash_code,
    s.note,
    b.bill_number,
    b.vendor_id,
    v.name AS vendor_name,
    b.currency,
    (( SELECT COALESCE(sum((l.amount + l.tax_amount)), (0)::numeric) AS "coalesce"
           FROM fin_bill_lines l
          WHERE (l.bill_id = b.id)) - ( SELECT COALESCE(sum(p.amount), (0)::numeric) AS "coalesce"
           FROM fin_payments p
          WHERE (p.bill_id = b.id))) AS outstanding,
    (s.scheduled_date <= fin_company_today(s.company_id)) AS is_due
   FROM ((fin_payment_schedules s
     JOIN fin_bills b ON ((b.id = s.bill_id)))
     LEFT JOIN fin_vendors v ON ((v.id = b.vendor_id)))
  WHERE (s.status = 'scheduled'::text);

-- fin_report_schedules_due: 1 use(s).
create or replace view fin_report_schedules_due with (security_invoker = true) as
 SELECT s.id AS schedule_id,
    s.company_id,
    s.report_id,
    s.recipient_id,
    s.cadence,
    s.next_run_on,
    r.name AS report_name
   FROM ((fin_report_schedules s
     JOIN fin_report_definitions r ON ((r.id = s.report_id)))
     JOIN profiles p ON ((p.id = s.recipient_id)))
  WHERE (s.is_active AND (s.next_run_on <= fin_company_today(s.company_id)) AND (p.company_id = s.company_id) AND (p.status = 'active'::text) AND (EXISTS ( SELECT 1
           FROM fin_roles fr
          WHERE ((fr.company_id = s.company_id) AND (fr.user_id = s.recipient_id)))));
