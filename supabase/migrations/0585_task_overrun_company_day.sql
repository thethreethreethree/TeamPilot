-- 0585 — A task slips by its company's day, and a deleted task never slips.
--
-- The overdue sweep compared due dates with current_date, the database's UTC day. A Los Angeles company's task due
-- today was marked slipped at 4 pm local time, the moment UTC rolled over. It also had no deleted_at filter, so a
-- deleted overdue task still produced a slip event and a task_slipped signal, which feed problem detection.
--
-- Both functions now use fin_company_today(company) from 0583 (the company's timezone, falling back to the
-- database day) and skip deleted tasks. Bodies otherwise unchanged from 0184; grants are kept by CREATE OR REPLACE.

create or replace function emit_task_overran_event(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task     tasks%rowtype;
  v_event_id uuid;
begin
  select * into v_task from tasks where id = p_task_id;
  if v_task.id is null then
    return;
  end if;
  -- Only OPEN tasks past their due date qualify. Completed AND Cancelled are both
  -- terminal (closed business) — a cancelled task did not slip, it was deliberately
  -- ended. Re-checked here (not just in the sweep query) so a direct/again call can't
  -- emit a slip for a closed or not-yet-due task.
  if v_task.due_date is null
     or v_task.deleted_at is not null
     or v_task.due_date >= fin_company_today(v_task.company_id)
     or v_task.status in ('Completed', 'Cancelled') then
    return;
  end if;

  -- Dedup: one slip event per task. The task stays overdue every day; without
  -- this the sweep would emit a fresh slip on every run.
  if exists (
    select 1 from events e
    where e.kind = 'task.overran_due_date'
      and e.subject = 'task:' || v_task.id::text
  ) then
    return;
  end if;

  insert into events (company_id, actor, kind, subject, payload, occurred_at)
  values (
    v_task.company_id,
    null,
    'task.overran_due_date',
    'task:' || v_task.id::text,
    jsonb_build_object(
      'task_id', v_task.id,
      'due_date', v_task.due_date,
      'days_overdue', (fin_company_today(v_task.company_id) - v_task.due_date)
    ),
    now()
  )
  returning id into v_event_id;

  -- CRITICAL: events do NOT auto-derive signals — every emitter derives explicitly.
  -- Without this the event exists but the `task_slipped` signal never materializes.
  perform derive_signals_for_event(v_event_id);
end;
$$;

-- Batch candidate query: exclude Completed OR Cancelled (was: Completed only).
create or replace function run_task_overrun_sweep(p_limit int default 500)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      uuid;
  v_before  bigint;
  v_after   bigint;
  v_emitted int := 0;
begin
  for v_id in
    select t.id
    from tasks t
    where t.due_date is not null
      and t.deleted_at is null
      and t.due_date < fin_company_today(t.company_id)
      and t.status not in ('Completed', 'Cancelled')
      and not exists (
        select 1 from events e
        where e.kind = 'task.overran_due_date'
          and e.subject = 'task:' || t.id::text
      )
    order by t.due_date asc
    limit greatest(p_limit, 1)
  loop
    select count(*) into v_before from events
      where kind = 'task.overran_due_date' and subject = 'task:' || v_id::text;
    perform emit_task_overran_event(v_id);
    select count(*) into v_after from events
      where kind = 'task.overran_due_date' and subject = 'task:' || v_id::text;
    if v_after > v_before then
      v_emitted := v_emitted + 1;
    end if;
  end loop;
  return v_emitted;
end;
$$;
