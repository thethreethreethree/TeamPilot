-- 0523 — every event kind that only the server writes is refused from a member's session (review 2026-12-14). Re-runnable.
--
-- The "events - all" policy lets a member insert ANY kind into their company (actor self or null), and readers take the
-- newest row per subject without checking the actor. 0522 closed the two coach-verdict kinds. An outside review then
-- traced every reader that turns an event into something another person sees, is scored on, or is notified about, and
-- these kinds are written ONLY by the service role or a SECURITY DEFINER function (production 2026-12-14: the four
-- care emitters and emit_task_overran_event are DEFINER; the rest are createAdminClient inserts), so refusing them
-- from 'authenticated' / 'anon' changes nothing the app does:
--   coach.session_summary_generated / _intel_ / _moments_ / _pivot_  — the AI's output on a call: the summary page, the
--       CRM export, the market read, deal sentiment and the SQL deal warnings take the newest row;
--   coach.dissect_generated   — rating inputs, the manager assessment, the team brief prompt (0113 flagged this one);
--   coach.pitch_score_answered — a manager's answer that closes a rep's score dispute, and coaching credit;
--   coach.practice_scored     — practice attempts and scores a manager reads;
--   task.overran_due_date     — its presence suppresses the task_slipped signal (§3.2);
--   care.conversation.message_added / assigned / guidance_requested / durability_due — notifications, shown as
--       "System" when the actor is null, and the durability dedup.
-- Kinds whose legitimate writer is still a member's own client (mentions, step completion, consent, disputes, reviews,
-- suggestion feedback) are not in this list; each needs its writer moved to the server first.

create or replace function public.guard_coach_verdict_events()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and NEW.kind in (
    'coach.message_graded', 'coach.analyze_returned',                                   -- 0522
    'coach.session_summary_generated', 'coach.session_intel_generated',
    'coach.session_moments_generated', 'coach.session_pivot_generated',
    'coach.dissect_generated', 'coach.pitch_score_answered', 'coach.practice_scored',
    'task.overran_due_date',
    'care.conversation.message_added', 'care.conversation.assigned',
    'care.conversation.guidance_requested', 'care.conversation.durability_due'
  ) then
    raise exception 'events of kind % are written by the server only', NEW.kind;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_guard_coach_verdict_events on public.events;
create trigger trg_guard_coach_verdict_events
  before insert on public.events
  for each row execute function public.guard_coach_verdict_events();
