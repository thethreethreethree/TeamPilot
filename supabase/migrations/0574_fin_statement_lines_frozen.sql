-- 0574 — An imported bank or card line can only be ignored or un-ignored by a client; everything else is frozen.
--
-- Review 2026-12-21: the update policies on fin_bank_transactions (0145) and fin_card_transactions (0160) allow any
-- column for a user with enter rights. The app only ever sets status 'ignored' on an unmatched bank line, but a
-- direct PostgREST call could change an imported line's amount or date, or set status 'matched' with no match row,
-- which hides it from reconciliation for good. Matching itself runs in SECURITY DEFINER functions (as the table
-- owner), so this guard applies only to client roles, the same test 0227 uses.
-- Safe to re-run: create or replace function, drop trigger if exists, create trigger.

create or replace function fin_statement_line_client_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
      raise exception '%: an imported line can only be ignored or brought back; its details are fixed', tg_table_name
        using errcode = 'P0001';
    end if;
    if new.status is distinct from old.status
       and not ((old.status = 'unmatched' and new.status = 'ignored') or (old.status = 'ignored' and new.status = 'unmatched')) then
      raise exception '%: only reconciliation can mark a line matched or unmatch it', tg_table_name
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists fin_statement_line_client_guard on fin_bank_transactions;
create trigger fin_statement_line_client_guard before update on fin_bank_transactions
  for each row execute function fin_statement_line_client_guard();

drop trigger if exists fin_statement_line_client_guard on fin_card_transactions;
create trigger fin_statement_line_client_guard before update on fin_card_transactions
  for each row execute function fin_statement_line_client_guard();
