-- 0527 — Decision Dialogue events come only from an active participant of their topic (review 2026-12-14).
-- Re-runnable.
--
-- decision.opened / decision.decided feed every topic participant's notifications (api/notifications), and
-- decision.phase_entered / decision.system_responded feed the learning summary. All four are written as the member
-- (three routes that already require an active participant, and decide_chat_topic_decision, SECURITY INVOKER, whose
-- final events insert now also proves it). The events policy checked company and actor only, so any member could
-- file them against a topic they are not in — a locked topic included — and notify its people. The guard now requires
-- the subject to be chat_topic:<uuid> of a topic the caller actively participates in (is_topic_participant, 0081).
-- Server writers are untouched.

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

  -- 0527: Decision Dialogue events notify a topic's participants; only an active participant may write one.
  if NEW.kind like 'decision.%' then
    if NEW.subject !~* '^chat_topic:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not public.is_topic_participant(substring(NEW.subject from 12)::uuid) then
      raise exception 'decision events need a topic you are in';
    end if;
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
