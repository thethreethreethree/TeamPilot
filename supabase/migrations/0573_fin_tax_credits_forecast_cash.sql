-- 0573 — The tax report nets credit notes, the cash forecast counts each bill once, and draft entries stay out of cash.
--
-- Review 2026-12-21:
--   1. fin_tax_report (0150) summed output tax from sent/paid invoices and never subtracted issued credit notes,
--      whose lines carry tax_amount (0143). Issuing a credit note does not change the invoice status, so a fully
--      credited invoice still reported its whole output tax as owed. Credits now reduce output tax in the period
--      of their credit date, shared across the original invoice's jurisdictions by that invoice's tax.
--   2. fin_cash_commitments_net (0175) hid a bill whenever any scheduled payment existed whose bill had the same
--      bill_number. bill_number is unique per vendor only (0123), so another vendor's bill vanished, and a part
--      payment schedule hid the rest of the bill. The bill branch now subtracts what is scheduled for that bill
--      by id, and the _net view passes rows through (kept so the forecast function keeps its name to read).
--   3. fin_cash_today and fin_opening_imbalance put "status = 'posted'" in a LEFT JOIN condition, which keeps the
--      line and only drops the entry, so draft, pending and void lines were summed into today's cash (the
--      forecast's starting point) and into the opening-balance check. They now count posted lines only.
-- Column lists are unchanged; create or replace keeps every dependent. Safe to re-run.

-- fin_tax_report: from 0150
create or replace function fin_tax_report(p_from date default null, p_to date default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with out_tax as (
    select coalesce(tc.jurisdiction, 'Unassigned') as jur, sum(il.tax_amount) as amt
    from fin_invoice_lines il
    join fin_invoices i on i.id = il.invoice_id
    left join fin_tax_codes tc on tc.id = il.tax_code_id
    where i.company_id = auth_company_id() and i.status in ('sent','paid') and il.tax_amount > 0
      and (p_from is null or i.invoice_date >= p_from) and (p_to is null or i.invoice_date <= p_to)
    group by coalesce(tc.jurisdiction, 'Unassigned')
  ),
  -- Output tax given back by issued credit notes, in the period of the credit date. A credit line has no tax
  -- code, so its tax is shared across the original invoice's jurisdictions in proportion to that invoice's tax.
  cn_tax as (
    select cn.invoice_id, sum(cl.tax_amount) as amt
    from fin_credit_note_lines cl
    join fin_credit_notes cn on cn.id = cl.credit_note_id
    where cn.company_id = auth_company_id() and cn.status = 'issued' and cl.tax_amount > 0
      and (p_from is null or cn.credit_date >= p_from) and (p_to is null or cn.credit_date <= p_to)
    group by cn.invoice_id
  ),
  inv_jur as (
    select il.invoice_id, coalesce(tc.jurisdiction, 'Unassigned') as jur, sum(il.tax_amount) as t
    from fin_invoice_lines il
    left join fin_tax_codes tc on tc.id = il.tax_code_id
    where il.invoice_id in (select invoice_id from cn_tax) and il.tax_amount > 0
    group by il.invoice_id, coalesce(tc.jurisdiction, 'Unassigned')
  ),
  inv_share as (
    select invoice_id, jur, t, sum(t) over (partition by invoice_id) as tot from inv_jur
  ),
  credited as (
    select coalesce(ij.jur, 'Unassigned') as jur,
           sum(case when ij.invoice_id is null then c.amt
                    else round(c.amt * ij.t / ij.tot, 4) end) as amt
    from cn_tax c
    left join inv_share ij on ij.invoice_id = c.invoice_id
    group by coalesce(ij.jur, 'Unassigned')
  ),
  in_tax as (
    select coalesce(tc.jurisdiction, 'Unassigned') as jur, sum(bl.tax_amount) as amt
    from fin_bill_lines bl
    join fin_bills b on b.id = bl.bill_id
    left join fin_tax_codes tc on tc.id = bl.tax_code_id
    where b.company_id = auth_company_id() and b.status in ('approved','paid') and bl.tax_amount > 0
      and (p_from is null or b.bill_date >= p_from) and (p_to is null or b.bill_date <= p_to)
    group by coalesce(tc.jurisdiction, 'Unassigned')
  ),
  net_out as (
    select j.jur, coalesce(o.amt, 0) - coalesce(c.amt, 0) as amt
    from (select jur from out_tax union select jur from credited) j
    left join out_tax o on o.jur = j.jur
    left join credited c on c.jur = j.jur
  ),
  jur as (select jur from net_out union select jur from in_tax)
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object(
      'jurisdiction', j.jur,
      'output_tax', coalesce(o.amt, 0),
      'input_tax',  coalesce(i.amt, 0),
      'net_tax',    coalesce(o.amt, 0) - coalesce(i.amt, 0)
    ) order by j.jur), '[]'::jsonb),
    'total_output', (select coalesce(sum(amt),0) from net_out),
    'total_input',  (select coalesce(sum(amt),0) from in_tax),
    'total_net',    (select coalesce(sum(amt),0) from net_out) - (select coalesce(sum(amt),0) from in_tax)
  )
  from jur j
  left join net_out o on o.jur = j.jur
  left join in_tax  i on i.jur = j.jur;
$$;

-- fin_cash_today: from 0175
create or replace view fin_cash_today with (security_invoker = true) as
  select a.company_id,
         coalesce(sum(l.base_debit - l.base_credit) filter (where e.id is not null), 0)::numeric(19,4) as cash_now
    from fin_cash_accounts a
    left join fin_journal_lines   l on l.account_id = a.id
    left join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
   group by a.company_id;

-- fin_cash_commitments: from 0175
create or replace view fin_cash_commitments with (security_invoker = true) as
  -- Money owed TO us: invoices sent and not fully paid. Outstanding nets BOTH receipts and issued
  -- credit notes (0143 added the `credited` column) — total − received − credited — so a credited
  -- invoice does not sit in the forecast as inflow that will never arrive. (fin_invoice_summary has
  -- no `paid` column — that is fin_bill_summary; invoices use `received`.)
  select i.company_id,
         'inflow'::text                              as direction,
         coalesce(i.due_date, i.invoice_date)        as expected_on,
         (i.total - i.received - i.credited)::numeric(19,4)  as amount,
         'invoice'::text                             as source_type,
         i.invoice_number                            as source_ref
    from fin_invoice_summary i
   where i.status = 'sent'
     and (i.total - i.received - i.credited) > 0

  union all

  -- Money we owe: bills approved but not fully paid.
  select b.company_id,
         'outflow',
         coalesce(b.due_date, b.bill_date),
         (b.total - b.paid - coalesce(sched.amount, 0))::numeric(19,4),
         'bill',
         b.bill_number
    from fin_bill_summary b
    -- What is already scheduled for THIS bill (by id) is counted in the scheduled branch below; only the
    -- rest of the bill stays here. Review 2026-12-21: matching by bill_number hid another vendor's bill of
    -- the same number, and any schedule, even a part payment, hid the whole remaining bill.
    left join lateral (select sum(s.amount) as amount from fin_payment_schedules s
                        where s.bill_id = b.id and s.status = 'scheduled') sched on true
   where b.status = 'approved'
     and (b.total - b.paid - coalesce(sched.amount, 0)) > 0

  union all

  -- Payments someone has explicitly scheduled (0158).
  -- NOTE: a scheduled payment settles a bill that is ALSO in the branch above. Counting both would
  -- DOUBLE the outflow — the single most likely bug in this whole view, and it would make the company
  -- look like it runs out of money weeks before it does. So the bill branch excludes any bill with a
  -- live schedule, below.
  select s.company_id,
         'outflow',
         s.scheduled_date,
         s.amount,
         'scheduled_payment',
         'Scheduled payment'
    from fin_payment_schedules s
   where s.status = 'scheduled'

  union all

  -- Recurring bills (0140): the NEXT occurrence only. Projecting twelve months of rent forward would be
  -- extrapolation wearing a commitment's clothes — we know the next one is due; we do not know the
  -- landlord will still be the landlord in November.
  select r.company_id,
         'outflow',
         r.next_date,
         (r.amount + r.tax_amount)::numeric(19,4),
         'recurring',
         -- source_ref: the recurring bill's label, parallel to invoice_number / bill_number above.
         -- CORRECTED 2026-07-20: this read `r.memo`, a column fin_recurring_bills (0140) never had — it
         -- has `description`. The migration failed on first apply (`column r.memo does not exist`); it had
         -- been latent-broken since written because it had never been run anywhere.
         r.description
    from fin_recurring_bills r
   where r.is_active;

create or replace view fin_cash_commitments_net with (security_invoker = true) as
  select c.* from fin_cash_commitments c;

-- fin_opening_imbalance: from 0169
create or replace view fin_opening_imbalance with (security_invoker = true) as
  select a.company_id,
         coalesce(sum(l.credit) filter (where e.id is not null) - sum(l.debit) filter (where e.id is not null), 0) as obe_balance
    from fin_accounts a
    left join fin_journal_lines l   on l.account_id = a.id
    left join fin_journal_entries e on e.id = l.entry_id and e.status = 'posted'
   where a.code = '3900'
   group by a.company_id;
