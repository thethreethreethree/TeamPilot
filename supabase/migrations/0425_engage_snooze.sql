-- 0425 — snooze a flow step (2026-12-03; RSS plan Phase 20b; Gong F26.3 "snooze"; founder picker "Engage to-dos & flows").
-- Re-runnable.
--
-- A rep can put off the step in front of them: "remind me tomorrow / in 3 days / in a week". Like every other move on an
-- enrolment it is a row in engage_activities (append-only, §3.1), and the enrolment's due time is still the replay of
-- those rows (flows.ts replayEnrolment): a snooze on the current step makes it due no earlier than snooze_until; doing
-- or skipping the step moves on and the snooze ends with it. Nothing is edited.
--
-- snooze_until is set on a snooze and only on a snooze, and lies after the row's own time, at most 31 days on (the
-- route offers 1, 3 or 7 days). No personal data: a time, nothing else, so erasure is unchanged. Existing policies
-- (0377: a row on an enrolment the caller can see, written as themselves) cover it; no new policy.
alter table public.engage_activities add column if not exists snooze_until timestamptz;

alter table public.engage_activities drop constraint if exists engage_activities_action_check;
alter table public.engage_activities add constraint engage_activities_action_check
  check (action in ('complete_step', 'skip_step', 'pause', 'resume', 'remove', 'replied', 'meeting_booked', 'opted_out', 'snooze'));

alter table public.engage_activities drop constraint if exists engage_activities_snooze;
alter table public.engage_activities add constraint engage_activities_snooze
  check ((action = 'snooze') = (snooze_until is not null)
         and (snooze_until is null or (snooze_until > created_at and snooze_until <= created_at + interval '31 days')));
