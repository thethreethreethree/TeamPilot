-- 0576 — A report schedule keeps its day of the month, and a late one catches up in one step.
--
-- Review 2026-12-21: fin_record_report_delivery (0172) advanced next_run_on with "+ interval '1 month'" from the
-- stored date, so a schedule set for the 31st became the 28th after February and stayed there. And a schedule
-- left in the past (the cron dormant) moved one cycle per daily run, so its recipient got one report a day until
-- it caught up. The day chosen at creation is now stored (anchor_day), set by the database at insert and frozen
-- with the other fixed columns; each delivery moves forward on that day, clamped to the month's length, and
-- past today. Production held 0 schedules when this was written. Safe to re-run.

alter table fin_report_schedules add column if not exists anchor_day smallint;
do $$ begin
  alter table fin_report_schedules add constraint fin_report_sched_anchor_ck check (anchor_day between 1 and 31);
exception when duplicate_object then null; end $$;
update fin_report_schedules set anchor_day = extract(day from next_run_on)::smallint where anchor_day is null;

create or replace function fin_sched_set_anchor() returns trigger
language plpgsql set search_path = public as $$
begin
  new.anchor_day := extract(day from new.next_run_on)::smallint;   -- the database decides it, not the client
  return new;
end $$;
drop trigger if exists fin_sched_set_anchor_trg on fin_report_schedules;
create trigger fin_sched_set_anchor_trg before insert on fin_report_schedules
  for each row execute function fin_sched_set_anchor();

create or replace function fin_sched_freeze() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.company_id   := old.company_id;
  new.created_by   := old.created_by;
  new.recipient_id := old.recipient_id;
  new.report_id    := old.report_id;
  new.anchor_day   := old.anchor_day;
  return new;
end $$;

create or replace function fin_record_report_delivery(
  p_schedule uuid, p_status text, p_detail text default null, p_rows int default null
) returns void
language plpgsql security definer set search_path = public as $$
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
    exit when v_next > current_date;
  end loop;

  update fin_report_schedules set next_run_on = v_next where id = p_schedule;
end $$;
