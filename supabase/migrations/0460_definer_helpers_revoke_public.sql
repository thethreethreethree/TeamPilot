-- 0460 — internal SECURITY DEFINER helpers are not callable by clients: revoke from PUBLIC, not only from roles.
--
-- Why
-- ───
-- 0122 / 0147 / 0183 revoked EXECUTE on these helpers "from authenticated, anon". Postgres grants EXECUTE on every new
-- function to PUBLIC, and anon / authenticated inherit PUBLIC — so those revokes removed nothing. Production
-- 2026-12-10 (pg_proc.proacl): fin_obe_account, fin_account_by_code, fin_post_system_entry ... all carry `=X/postgres`
-- (PUBLIC). An anonymous call through PostgREST with the public anon key returned 200 for fin_account_by_code and
-- count_user_casual_uploads_today (probe with a made-up id). fin_obe_account and fin_inventory_accounts take a
-- company id with no caller check and INSERT accounts into that company's chart of accounts.
--
-- Also here: four server-only functions that had explicit anon / authenticated grants and no caller check —
-- run_task_overrun_sweep and fin_record_report_delivery (called only by crons through the service role),
-- emit_task_overran_event (called only by the sweep), count_user_casual_uploads_today (no caller), and
-- recompute_file_classification (called only by its triggers).
--
-- Every in-database caller of these is itself SECURITY DEFINER (production, 2026-12-10), so it calls as the owner and
-- is unaffected; no policy references them; the app calls run_task_overrun_sweep and fin_record_report_delivery with
-- the service role, which keeps its explicit grant.

do $$
declare
  f text;
begin
  foreach f in array array[
    'fin_get_rate(uuid, character, character, date)',
    'fin_account_by_code(uuid, text)',
    'fin_approval_limit_for(uuid, uuid)',
    'fin_mileage_rate_for(uuid, date, text)',
    'fin_per_diem_rate_for(uuid, date, text)',
    'fin_obe_account(uuid)',
    'fin_inventory_accounts(uuid)',
    'fin_post_system_entry(uuid, date, uuid, text, text, jsonb)',
    'run_task_overrun_sweep(integer)',
    'emit_task_overran_event(uuid)',
    'fin_record_report_delivery(uuid, text, text, integer)',
    'count_user_casual_uploads_today(uuid)',
    'recompute_file_classification(uuid)'
  ] loop
    if to_regprocedure('public.' || f) is not null then
      execute format('revoke execute on function public.%s from public, anon, authenticated', f);
      execute format('grant execute on function public.%s to service_role', f);
    end if;
  end loop;
end $$;
