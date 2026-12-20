-- 0572 — Reconciliation stays one-to-one, and card auto-match pairs charges with real claims only.
--
-- Review 2026-12-21:
--   1. fin_reconciliation_matches was unique on bank_transaction_id only. fin_match_bank_txn checked
--      "entry already reconciled?" with a plain EXISTS and no lock, so two clerks matching two bank lines to the
--      same GL entry at once (or a manual match during auto-match) both passed and one entry was reconciled twice.
--      The card table already has both unique constraints (0160). Production held 0 matches when this was written.
--   2. fin_auto_match_card compared abs(amount), so a refund (negative, 0160) could consume the claim meant for the
--      charge, and it accepted draft or rejected claims as proof. It now looks at charges only, at claims that were
--      submitted, approved or reimbursed, and walks the lines in date order so the result does not depend on
--      physical row order.
--   3. Both auto-match functions picked their candidate with min() over a uuid. Postgres (production runs 17.6) has
--      no min(uuid), and a plpgsql body is only checked when it runs, so each run failed as soon as one unmatched
--      line was looked at. Both now take min(id::text)::uuid; with exactly one candidate it is that candidate.
-- Safe to re-run: create unique index if not exists; create or replace function.

create unique index if not exists fin_recon_match_entry_uq on fin_reconciliation_matches (entry_id);

create or replace function fin_match_bank_txn(p_txn_id uuid, p_entry_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_ecompany uuid; v_status text;
begin
  if not fin_can_enter() then raise exception 'Not authorized to reconcile'; end if;
  select company_id, status into v_company, v_status from fin_bank_transactions where id = p_txn_id for update;
  if v_company is null or v_company <> auth_company_id() then raise exception 'Bank transaction not found in your company'; end if;
  if v_status = 'matched' then raise exception 'That bank line is already matched'; end if;
  select company_id into v_ecompany from fin_journal_entries where id = p_entry_id and status = 'posted';
  if v_ecompany is null or v_ecompany <> auth_company_id() then raise exception 'Entry not found (or not posted) in your company'; end if;
  if exists (select 1 from fin_reconciliation_matches where entry_id = p_entry_id) then
    raise exception 'That ledger entry is already reconciled to another bank line';
  end if;
  begin
    insert into fin_reconciliation_matches (company_id, bank_transaction_id, entry_id)
      values (v_company, p_txn_id, p_entry_id);
  exception when unique_violation then
    -- Lost a race with another match of the same entry: same answer as the check above.
    raise exception 'That ledger entry is already reconciled to another bank line';
  end;
  update fin_bank_transactions set status = 'matched' where id = p_txn_id;
end $$;

create or replace function fin_auto_match_bank(p_bank_account_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_company uuid; v_gl uuid; v_txn record; v_entry uuid; v_n int; v_matched int := 0; v_ins int;
begin
  if not fin_can_enter() then raise exception 'Not authorized to reconcile'; end if;
  select company_id, gl_account_id into v_company, v_gl from fin_bank_accounts where id = p_bank_account_id;
  if v_company is null or v_company <> auth_company_id() then raise exception 'Bank account not found in your company'; end if;

  for v_txn in
    select * from fin_bank_transactions where bank_account_id = p_bank_account_id and status = 'unmatched'
     order by txn_date, id
  loop
    with cand as (
      select e.id
      from fin_journal_lines l
      join fin_journal_entries e on e.id = l.entry_id
      where l.account_id = v_gl and e.status = 'posted'
        and e.entry_date between v_txn.txn_date - 3 and v_txn.txn_date + 3
        and ((v_txn.amount > 0 and l.base_debit = v_txn.amount)
          or (v_txn.amount < 0 and l.base_credit = -v_txn.amount))
        and not exists (select 1 from fin_reconciliation_matches m where m.entry_id = e.id)
      group by e.id
    )
    select count(*), min(id::text)::uuid into v_n, v_entry from cand;
    if v_n = 1 then
      -- No conflict target: either unique (this bank line, or that entry taken meanwhile) skips the pair
      -- instead of aborting the whole run, and only a pair actually written marks the line matched.
      insert into fin_reconciliation_matches (company_id, bank_transaction_id, entry_id)
        values (v_company, v_txn.id, v_entry)
        on conflict do nothing;
      get diagnostics v_ins = row_count;
      if v_ins = 1 then
        update fin_bank_transactions set status = 'matched' where id = v_txn.id;
        v_matched := v_matched + 1;
      end if;
    end if;
  end loop;
  return v_matched;
end $$;

create or replace function fin_auto_match_card(p_card_id uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare v_company uuid; v_txn record; v_item uuid; v_n int := 0; v_cnt int; v_ins int;
begin
  if not fin_can_enter() then raise exception 'Not authorized to reconcile card transactions'; end if;
  select company_id into v_company from fin_corporate_cards where id = p_card_id;
  if v_company is null or v_company <> auth_company_id() then
    raise exception 'Card not found in your company';
  end if;

  for v_txn in
    select * from fin_card_transactions
     where card_id = p_card_id and status = 'unmatched' and amount > 0   -- charges only; a refund proves no claim
     order by txn_date, id
  loop
    select count(*), min(ei.id::text)::uuid into v_cnt, v_item
      from fin_expense_items ei
      join fin_expense_reports er on er.id = ei.report_id
     where er.company_id = v_company
       and er.status in ('submitted','approved','reimbursed')           -- a draft or rejected claim is not proof
       and abs(ei.amount + ei.tax_amount - v_txn.amount) < 0.005          -- equal to the cent
       and ei.expense_date between v_txn.txn_date - 3 and v_txn.txn_date + 3
       and not exists (select 1 from fin_card_matches m where m.expense_item_id = ei.id);

    if v_cnt = 1 then
      insert into fin_card_matches (company_id, card_transaction_id, expense_item_id, matched_by)
        values (v_company, v_txn.id, v_item, auth.uid())
        on conflict do nothing;
      get diagnostics v_ins = row_count;
      if v_ins = 1 then
        update fin_card_transactions set status = 'matched' where id = v_txn.id;
        v_n := v_n + 1;
      end if;
    end if;
  end loop;
  return v_n;
end $$;
