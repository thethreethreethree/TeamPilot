-- 0582 — The integrity check's "posted documents" test covers every kind of document, not bills only.
--
-- Check 6 of fin_integrity_check (0178) is labelled "Posted documents have their ledger entries" but only
-- looked at bills. A sent invoice, issued credit note, approved expense report, posted payroll run, receipt
-- or payment whose entry went missing passed it. It now covers all of them, and also catches a document
-- that points at an entry which is not posted. The body is otherwise 0178's, unchanged.

create or replace function fin_integrity_check()
returns table (check_name text, passed boolean, detail text)
language plpgsql stable security definer set search_path = public as $$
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
     and e.entry_date > current_date;
end $$;
