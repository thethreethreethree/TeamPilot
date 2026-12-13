-- 0524 — a member may only write events about calls they can open; consent and mentions are server-only (review
-- 2026-12-14). Re-runnable.
--
-- 1. The events insert check is company + actor only. The read side already follows the call (0348
--    rss_call_events_follow_call: a sales_session:/pitch: event is visible only with its call), but nothing stopped a
--    member WRITING one about a teammate's call they cannot open, and readers take the newest row per subject. The guard
--    now requires, for a member session, that a sales_session:<id> or pitch:<id> subject names a call / score the member
--    can read under their own RLS (the function is SECURITY INVOKER, so its lookup runs as the member). Every legitimate
--    member write is about a call they can open (their own, or one in their tree); server writers pass untouched.
-- 2. coach.recording_consent_confirmed and mention.created join the server-only kinds (0522/0523): since 23d2343 the
--    consent route and emitMentionEvents write them with the service role, after their own checks.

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
    'coach.recording_consent_confirmed', 'mention.created'                               -- 0524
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

drop trigger if exists trg_guard_coach_verdict_events on public.events;
create trigger trg_guard_coach_verdict_events
  before insert on public.events
  for each row execute function public.guard_coach_verdict_events();
