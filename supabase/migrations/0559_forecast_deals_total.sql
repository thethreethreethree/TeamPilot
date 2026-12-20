-- 0559 — a forecast remembers how many open deals stood behind it (pipeline review 2026-12-20, finding 5). Re-runnable.
--
-- 0376 caps the snapshot of deals behind a submitted number at 500 (jsonb_array_length(deals) <= 500). A rep with more
-- open deals closing in the quarter had the list cut to an arbitrary 500, and the history line then said "with 500 open
-- deals behind it" as if that were all of them. The route now keeps the 500 largest; this column keeps the true count,
-- so the history can say how many there were and that the list holds the largest. Null on rows written before it, where
-- the list is the whole snapshot or (rarely) an unmarked 500.

alter table public.forecast_submissions add column if not exists deals_total integer;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'forecast_submissions_deals_total_check' and conrelid = 'public.forecast_submissions'::regclass) then
    alter table public.forecast_submissions add constraint forecast_submissions_deals_total_check
      check (deals_total is null or (deals_total >= 0 and deals_total >= jsonb_array_length(deals)));
  end if;
end $$;
