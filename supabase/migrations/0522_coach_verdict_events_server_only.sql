-- 0522 — the AI coach's verdict events are written by the server only (review 2026-12-14). Re-runnable.
--
-- coach.message_graded (the grader's verdict on a sent message) and coach.analyze_returned (the analyzer's verdict)
-- feed the leadership readout's §3.5 communication-grade mix and the coach's own memory. The "events - all" policy lets
-- a member insert ANY kind into their company with themselves (or no one) as actor, so a member could add
-- "productive" grades by hand and move the mix. Since f7bcce4 both kinds are written by the server (service role,
-- writeCoachVerdictEvent), so a member's session never needs to write them. Every other kind is unchanged.

create or replace function public.guard_coach_verdict_events()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon')
     and NEW.kind in ('coach.message_graded', 'coach.analyze_returned') then
    raise exception 'events of kind % are written by the server only', NEW.kind;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_coach_verdict_events on public.events;
create trigger trg_guard_coach_verdict_events
  before insert on public.events
  for each row execute function public.guard_coach_verdict_events();
