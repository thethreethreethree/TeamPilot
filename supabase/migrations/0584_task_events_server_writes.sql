-- 0584 — A task written by the server (a pipeline agent's to-do) records its history instead of being refused.
--
-- Every insert or change on tasks fires tasks_emit_events, which called record_event(). record_event takes the
-- company from the signed-in user and raises when there is none. The pipeline agents add their to-do with the
-- service-role client, which has no signed-in user, so every agent to-do was refused ("Couldn't add the to-do").
--
-- task_event() keeps the signed-in path exactly as before (the caller's own company, the caller as actor). Only
-- when there is no user at all, the server path, does it use the task's own company, with no actor. A signed-in
-- caller without a company (a removed member) still gets no fallback: the events policy refuses the write, and
-- the tasks policy already refuses that caller before the trigger runs.

create or replace function public.task_event(p_company uuid, p_kind text, p_subject text, p_payload jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_company uuid := auth_company_id();
  v_id uuid;
begin
  if v_company is null and auth.uid() is null then
    v_company := p_company;
  end if;
  if v_company is null then
    raise exception 'record_event called without an authenticated company context';
  end if;
  insert into events (company_id, kind, subject, actor, payload)
    values (v_company, p_kind, p_subject, auth.uid(), p_payload)
    returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.task_event(uuid, text, text, jsonb) from public, anon;
grant execute on function public.task_event(uuid, text, text, jsonb) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tasks_emit_events()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_event_id uuid;
begin
  if TG_OP = 'INSERT' then
    -- task.created
    v_event_id := task_event(NEW.company_id, 
      'task.created',
      'task:' || NEW.id::text,
      jsonb_build_object(
        'task_id', NEW.id,
        'title', NEW.title,
        'department', NEW.department,
        'assignee', NEW.assignee,
        'status', NEW.status,
        'priority', NEW.priority,
        'due_date', NEW.due_date
      )
    );
    perform derive_signals_for_event(v_event_id);
    return NEW;
  end if;

  if TG_OP = 'UPDATE' then
    -- Status change is the most operationally meaningful signal source.
    if OLD.status is distinct from NEW.status then
      v_event_id := task_event(NEW.company_id, 
        'task.status_changed',
        'task:' || NEW.id::text,
        jsonb_build_object(
          'task_id', NEW.id,
          'from', OLD.status,
          'to', NEW.status,
          'title', NEW.title
        )
      );
      perform derive_signals_for_event(v_event_id);
    end if;

    if OLD.priority is distinct from NEW.priority then
      v_event_id := task_event(NEW.company_id, 
        'task.priority_changed',
        'task:' || NEW.id::text,
        jsonb_build_object(
          'task_id', NEW.id,
          'from', OLD.priority,
          'to', NEW.priority
        )
      );
      perform derive_signals_for_event(v_event_id);
    end if;

    if OLD.assignee is distinct from NEW.assignee then
      v_event_id := task_event(NEW.company_id, 
        'task.reassigned',
        'task:' || NEW.id::text,
        jsonb_build_object(
          'task_id', NEW.id,
          'from', OLD.assignee,
          'to', NEW.assignee
        )
      );
      perform derive_signals_for_event(v_event_id);
    end if;

    if OLD.blocker_reason is distinct from NEW.blocker_reason
       and NEW.blocker_reason is not null then
      v_event_id := task_event(NEW.company_id, 
        'task.blocker_recorded',
        'task:' || NEW.id::text,
        jsonb_build_object(
          'task_id', NEW.id,
          'reason', NEW.blocker_reason
        )
      );
      perform derive_signals_for_event(v_event_id);
    end if;

    return NEW;
  end if;

  return NULL;
end;
$function$
;
