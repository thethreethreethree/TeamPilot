-- 0526 — task step / participant notices and the stored sales review are server-written (review 2026-12-14).
-- Re-runnable.
--
-- task.participant_added drives a teammate's inbox ("you were added to <task title>"), and task.step_completed /
-- task.step_reopened are the chain's record of progress. Both were inserted by SECURITY INVOKER triggers, i.e. as the
-- member, so the events policy had to let a member insert those kinds by hand too — with any title, any addressee.
--
-- 1. The two trigger functions run as their owner. They fire only AFTER the member's own task_steps / task_participants
--    write has passed that table's RLS, take the company from the task row, and read auth.uid() from the request as
--    before. A function that returns trigger cannot be called by RPC.
-- 2. The guard (0522/0523/0524) adds those three kinds and coach.sales_review_generated, which the review route writes
--    with the service role since 4e982f8.

alter function public.task_participant_added_emit_event() security definer set search_path = public;
alter function public.emit_task_step_event() security definer set search_path = public;

create or replace function public.guard_coach_verdict_events()
returns trigger language plpgsql set search_path = public as $$
declare
  ref text;
begin
  if current_user not in ('authenticated', 'anon') then
    return NEW;
  end if;

  if NEW.kind in (
    'coach.message_graded', 'coach.analyze_returned',                                   -- 0522
    'coach.session_summary_generated', 'coach.session_intel_generated',                 -- 0523
    'coach.session_moments_generated', 'coach.session_pivot_generated',
    'coach.dissect_generated', 'coach.pitch_score_answered', 'coach.practice_scored',
    'task.overran_due_date',
    'care.conversation.message_added', 'care.conversation.assigned',
    'care.conversation.guidance_requested', 'care.conversation.durability_due',
    'coach.recording_consent_confirmed', 'mention.created',                              -- 0524
    'coach.sales_review_generated',                                                      -- 0526
    'task.step_completed', 'task.step_reopened', 'task.participant_added'
  ) then
    raise exception 'events of kind % are written by the server only', NEW.kind;
  end if;

  if NEW.subject like 'sales_session:%' then
    ref := substring(NEW.subject from 15);
    if ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.coaching_sessions s where s.id = ref::uuid) then
      raise exception 'events about a call need a call you can open';
    end if;
  elsif NEW.subject like 'pitch:%' then
    ref := substring(NEW.subject from 7);
    if ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.pitch_scores p where p.id = ref::uuid) then
      raise exception 'events about a call need a call you can open';
    end if;
  end if;
  return NEW;
end;
$$;
