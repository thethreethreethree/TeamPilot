-- 0545 — A finance record names its author as the person who wrote it, never a colleague (founder picker 2026-12-18,
-- "Write and apply 0545"). Re-runnable.
--
-- WHY. Seven finance tables let anyone holding the finance role write a row "created by" a colleague straight through
-- PostgREST: fin_accounts, fin_customers, fin_exchange_rates, fin_periods, fin_recurring_bills, fin_settings and
-- fin_vendors. Their one "for all" policy checks the company and the finance capability, nothing about created_by
-- (0544's standing harness claim listed them as the open item). 0142 pinned the author on the document tables
-- (bills, invoices, POs) for segregation of duties and called these seven "optional hardening"; the attribution is
-- still a record people read, so it is pinned here too.
--
-- SHAPE — a RESTRICTIVE insert policy, not an edit of the "for all" ones. Those policies' with-check also judges every
-- UPDATE, so "created_by = auth.uid()" there would let only a row's creator ever edit a vendor or a period, breaking
-- ordinary work (0145's note on the same trap). A restrictive policy for INSERT is ANDed with the existing permissive
-- one on new rows only. Empty stays allowed: fin_init_finance seeds accounts without an author, and the rates route
-- writes none; service-role and SECURITY DEFINER paths bypass RLS as before. The app always sends the caller.
--
-- And the update half, as 0142: fin_freeze_created_by() stops any update from re-attributing an existing row. No app
-- path changes created_by on these tables (the contractors route patches is_1099 / tax fields only).

do $$
declare t text;
begin
  foreach t in array array['fin_accounts', 'fin_customers', 'fin_exchange_rates', 'fin_periods',
                           'fin_recurring_bills', 'fin_settings', 'fin_vendors'] loop
    execute format('drop policy if exists %I on public.%I', t || ' - author is the caller', t);
    execute format(
      'create policy %I on public.%I as restrictive for insert to public with check (created_by is null or created_by = auth.uid())',
      t || ' - author is the caller', t);
    execute format('drop trigger if exists fin_freeze_creator on public.%I', t);
    execute format('create trigger fin_freeze_creator before update on public.%I for each row execute function fin_freeze_created_by()', t);
  end loop;
end $$;
